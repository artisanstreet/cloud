<script lang="ts" effect>
  import { Effect } from "effect"
  import { Change, Crypto, Login, type Entry, denied, invalid, origin, parse_otp } from "@artisanstreet/passwords"
  import { key_for, type CodeValue } from "@artisanstreet/passwords/codes"
  import type { Desk } from "./desk.svelte.ts"
  import { retrieve } from "./code.ts"
  import { focus_handoff } from "./focus.svelte.ts"
  import Row from "./ui/row.svelte"
  import Field from "./ui/field.svelte"
  import Button from "./ui/button.svelte"

  let { desk, login, entry, write }: {desk:Desk;login:Login;entry:Entry;write:boolean}=$props()
  const vault=$derived(desk.vault?.packet.access.vault)
  const service=$derived(desk.platform.device?.codes)
  const owner=$derived(desk.current?.user.profile.id)
  let mode=$state<"idle"|"create"|"remove">("idle")
  let setup=$state("")
  let value=$state.raw<CodeValue|null>(null)
  const code=$derived(value && value.expires>desk.now ? value:null)
  const handoff=focus_handoff()
  const cancel=(restore?: "create" | "remove")=>{
    mode="idle"
    setup=""
    value=null
    if(restore)void handoff.cancel(restore)
  }
  const update=(content:Login)=>desk.update(Change.Edit({id:entry.id,fields:{...entry.fields,content}}))
  const create=Effect.gen(function*(){
    if(!vault || !service || !owner || login.otp || login.authenticator || !write)return yield* invalid("Choose a login without a saved verification key.")
    const session=desk.current
    const selected=login
    const otp=yield* parse_otp(setup)
    setup=""
    if(entry.history.some(item=>item.fields.content._tag==="Login" && item.fields.content.otp?.seed===otp.seed))
      return yield* invalid("This key appears in version history. Get a fresh setup key from the website first.")
    const authenticator={id:yield* Crypto.id,owner,digits:otp.digits,period:otp.period}
    const key=key_for(vault,entry.id,selected,authenticator)
    const codes=service
    const result=yield* codes.create(key,origin(selected.website)??entry.fields.title,otp)
    yield* Effect.gen(function*(){
      if(!desk.current || desk.current!==session || login!==selected || desk.page._tag!=="Item" || desk.page.id!==entry.id || mode!=="create")
        return yield* denied("The login changed. Set up verification again.")
      yield* update(Login.make({...selected,authenticator}))
    }).pipe(Effect.onError(()=>codes.remove(key).pipe(Effect.ignore)))
    mode="idle"
    value=result
  })
  const show=Effect.gen(function*(){
    if(!vault)return
    value=yield* retrieve(desk,vault,entry)
  })
  const remove=Effect.gen(function*(){
    const {authenticator,...remaining}=login
    if(!write || !authenticator || !vault)return
    const key=key_for(vault,entry.id,login,authenticator)
    const codes=service
    yield* update(Login.make(remaining))
    if(codes && (yield* codes.has(key)))yield* codes.remove(key)
    cancel()
  })
</script>

{#if login.authenticator}
  <Row title="Phone verification" detail={code ? "Expires in "+Math.ceil((code.expires-desk.now)/1000)+" s" : "Each code needs approval on the original phone."}>
    {#if code}<code>{code.code}</code>{/if}
    {#snippet action()}
      {#if code}
        <Button icon="copy" tone="quiet" aria-label="Copy verification code" title="Copy verification code" onclick={yield* desk.copy(code.code)} />
      {:else if login.authenticator.owner===owner}
        <Button disabled={desk.busy} onclick={yield* desk.handle(show)}>{service?"Show code":"Ask phone"}</Button>
      {/if}
      {#if write && mode!=="remove"}
        <Button disabled={desk.busy} data-handoff-trigger={handoff.trigger("remove")} onclick={()=>{mode="remove";void handoff.open("remove")}}>Remove</Button>
      {/if}
    {/snippet}
  </Row>
  {#if mode==="remove"}
    <div class="form">
      <p class="note">Switch verification off at the website or save its recovery codes first. Removing the link won’t turn off verification there. A key on this phone will be deleted.</p>
      <div class="actions">
        <Button data-handoff-target={handoff.target("remove")} onclick={()=>cancel("remove")}>Cancel</Button>
        <Button tone="danger" disabled={desk.busy} onclick={yield* desk.handle(remove)}>Remove phone verification</Button>
      </div>
    </div>
  {/if}
{:else if service && desk.biometrics && write}
  {#if mode==="create"}
    <div class="form">
      <Field label="New verification setup key"><input type="password" data-handoff-target={handoff.target("create")} bind:value={setup} autocomplete="off" spellcheck="false" placeholder="Base32 key or otpauth link" /></Field>
      <p class="note">Use a fresh key from the website. It stays on this phone and is excluded from backups. Save the site’s recovery codes in case you lose the phone or change your enrolled biometrics.</p>
      <div class="actions">
        <Button disabled={desk.busy} onclick={()=>cancel("create")}>Cancel</Button>
        <Button tone="horizon" disabled={desk.busy || !setup.trim()} onclick={yield* desk.handle(create)}>Save on this phone</Button>
      </div>
    </div>
  {:else}
    <div data-handoff-trigger={handoff.trigger("create")}>
      <Row title="Phone verification" detail="Keep the setup key on this phone and approve each use with biometrics." onclick={()=>{mode="create";void handoff.open("create")}} />
    </div>
  {/if}
{/if}
