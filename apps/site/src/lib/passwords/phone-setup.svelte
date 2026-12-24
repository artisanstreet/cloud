<script lang="ts" effect>
  import { Data, Effect } from "effect"
  import { Crypto, invalid } from "@artisanstreet/passwords"
  import { match_of } from "@artisanstreet/passwords/matching"
  import { phone_recovery_hash } from "@artisanstreet/passwords/protocol"
  import type { Progress } from "@artisanstreet/passwords/api"
  import type { Session } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"
  import Section from "./ui/section.svelte"
  import Field from "./ui/field.svelte"

  let { desk, session }: {desk:Desk;session:Session} = $props()
  type Stage=Data.TaggedEnum<{
    Start:{}
    Recovery:{code:string}
    Waiting:{progress:Progress;device:string|null}
  }>
  const Stage=Data.taggedEnum<Stage>()
  let stage=$state.raw<Stage>(Stage.Start())
  const phones=$derived(session.status?.devices.filter(d=>d.label==="Android" || d.label==="iPhone")??[])
  const enabled=$derived(desk.phone?.device)
  const current=$derived(phones.find(item=>item.id===enabled))
  const self=$derived(enabled===session.preferences.connection?.device)
  const signed=$derived(desk.platform.account && desk.account?.profile_id===session.user.profile.id)
  let selected=$derived(phones[0]?.id??"")
  let saved=$state(false)
  const forget = Effect.gen(function*(){
    yield* desk.persist({...session,preferences:{...session.preferences,observations:[]}})
    desk.notify("Local sign-in history cleared")
  })
  const prepare=Effect.gen(function*(){
    saved=false
    stage=Stage.Recovery({code:"AST-PHONE-"+(yield* Crypto.token)})
  })
  const request=Effect.gen(function*(){
    const action=stage
    const remote=desk.platform.api
    if(Stage.$is("Recovery")(action)){
      if(!saved || !selected)return yield* invalid("Choose a phone and save the recovery code first.")
      const device=selected
      const progress=yield* remote.phone_setup({action:"enable",device,recovery_hash:phone_recovery_hash(action.code)})
      saved=false
      stage=Stage.Waiting({progress,device})
      return
    }
    if(enabled){
      const progress=yield* remote.phone_setup({action:"disable",device:enabled})
      stage=Stage.Waiting({progress,device:null})
    }
  })
  const poll=Effect.gen(function*(){
    const pending=stage
    if(!Stage.$is("Waiting")(pending))return
    const progress=yield* desk.platform.api.phone_progress(pending.progress.id)
    if(stage!==pending || progress.state==="pending")return
    if(progress.id!==pending.progress.id)return yield* invalid("Check the sign-in request again.")
    if(progress.state!=="approved"){
      stage=Stage.Start()
      return yield* invalid(progress.state==="declined"?"Request declined.":"This request expired.")
    }
    desk.phone={device:pending.device,challenge:null}
    desk.notify(pending.device?"Sign-in approval is on":"Sign-in approval is off")
    stage=Stage.Start()
  })
  yield* Effect.forever(Effect.gen(function*(){
    yield* Effect.sleep(2000)
    if(Stage.$is("Waiting")(stage) && !desk.busy && !desk.error && !document.hidden)yield* desk.handle(poll)
  }))
</script>

{#if desk.phone && phones.length}
  <Section title="Artisan Street sign-in">
    {#if stage._tag==="Recovery"}
      {@const code=stage.code}
      <div class="form">
        <Field label="Approval phone">
          <select disabled={desk.busy} bind:value={selected}>
            {#each phones as phone (phone.id)}
              <option value={phone.id}>{phone.label} · Linked {new Date(phone.created_at).toLocaleString()}</option>
            {/each}
          </select>
        </Field>
        <p class="note">Save this sign-in recovery code away from your phone. Use it once after verifying your email or provider to stop sign-in approval and disconnect a lost phone. Your vault has a separate recovery key.</p>
        <code>{code}</code>
        <div class="controls">
          <Button icon="copy" onclick={yield* desk.copy(code)}>Copy</Button>
          <Button icon="download" onclick={yield* desk.handle(desk.download("Artisan Street sign-in recovery.txt",new Blob(["Artisan Street sign-in recovery\n\n"+code+"\n\nKeep private. Use once if you lose your phone. This is separate from the Passwords vault key.\n"],{type:"text/plain"})))}>Download</Button>
        </div>
        <label class="check"><input type="checkbox" bind:checked={saved} />I’ve saved my sign-in recovery code</label>
        <div class="actions">
          <Button disabled={desk.busy} onclick={()=>stage=Stage.Start()}>Cancel</Button>
          <Button tone="horizon" disabled={desk.busy || !saved || !selected} onclick={yield* desk.handle(request)}>Request approval</Button>
        </div>
      </div>
    {:else if stage._tag==="Waiting"}
      <div class="form">
        <p class="note">Open Passwords on your phone and tap this number.</p>
        <strong>{match_of(stage.progress.id).answer}</strong>
        <p class="note">This request expires in five minutes.</p>
        <div class="actions"><Button disabled={desk.busy} onclick={yield* desk.handle(poll)}>Check approval</Button></div>
      </div>
    {:else if enabled}
      <Row icon="shield-lock" title={self ? "This phone approves sign-ins" : "Phone approval is on"} detail={signed ? "Turn off approval before disconnecting this phone." : "Manage phone approval in Passwords on the web."}>
        {#snippet action()}{#if signed && current}<Button disabled={desk.busy} onclick={yield* desk.handle(request)}>Turn off</Button>{/if}{/snippet}
      </Row>
      {#if self && desk.platform.device}
        <Row title="Unusual sign-ins" detail="This phone checks recent approvals and declines for changes in browser, country and time. It keeps up to 32 reviews in local encrypted storage.">
          {#snippet action()}{#if session.preferences.observations?.length}<Button disabled={desk.busy} onclick={yield* desk.handle(forget)}>Clear history</Button>{/if}{/snippet}
        </Row>
      {/if}
    {:else if signed}
      <Row title="Approve sign-ins on your phone" detail="Use biometrics after email, Google or GitHub verification. Existing authenticator codes stay available." icon="shield-lock">
        {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(prepare)}>Set up</Button>{/snippet}
      </Row>
    {:else if desk.platform.device}
      <Row title="Approve sign-ins on this phone" detail="Open Passwords settings in your signed-in browser to turn on approval." icon="shield-lock" />
    {:else if desk.platform.account}
      <Row title="Phone approval" detail="Sign in to the same Artisan account to manage approval.">
        {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(desk.sign_in)}>Sign in</Button>{/snippet}
      </Row>
    {/if}
  </Section>
{/if}

<style>
  strong { font: 500 20px/24px var(--font-sans); }
</style>
