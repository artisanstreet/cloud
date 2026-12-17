<script lang="ts" effect>
  import { Effect, Option } from "effect"
  import { CoreApi, SecondFactor, type PhoneLoginResult } from "@artisanstreet/core-client"
  import { load_secret } from "./storage.ts"
  import { Feedback } from "./view.ts"
  import Heading from "../shell/heading.svelte"
  import Field from "../shell/field.svelte"
  import Well from "../shell/well.svelte"
  import FeedbackLabel from "../feedback/feedback.svelte"

  let { id, secret, submit, busy, problem }: {
    id:string
    secret?:string
    submit:(factor:SecondFactor)=>Effect.Effect<void,never,CoreApi>
    busy:boolean
    problem:boolean
  } = $props()
  type Mode="phone"|"recovery"|"authenticator"
  let mode=$state<Mode>("phone")
  let request=$state.raw<PhoneLoginResult["active"]>(null)
  let code=$state("")
  let failed=$state(false)
  let sent=$state(false)
  let edited=$state(false)
  const recovery=$derived(mode==="recovery")
  const change=(next:Mode)=>{
    edited=true
    code=""
    mode=next
  }
  const send=Effect.gen(function*(){
    if(busy || !code.trim())return
    edited=false
    yield* submit(recovery ? SecondFactor.Recovery({code:code.trim()}) : SecondFactor.Totp({code:code.trim()}))
  })
  const refresh=Effect.gen(function*(){
    if(busy || mode!=="phone" || sent || (request && request.state!=="pending") || document.hidden)return
    const service=yield* CoreApi
    const proof=secret ?? Option.getOrNull(yield* load_secret(id))
    if(!proof) {
      failed=true
      return
    }
    const {active}=yield* service.phone_sign_in(id,proof)
    failed=!active
    request=active
    if(active?.state==="approved" && mode==="phone" && !busy){
      sent=true
      edited=false
      yield* submit(SecondFactor.Phone({id:active.id}))
    }
  }).pipe(Effect.catch(()=>Effect.sync(()=>{failed=true})))
  yield* Effect.forever(Effect.gen(function*(){
    yield* refresh
    yield* Effect.sleep(2000)
  }))
</script>

{#if mode==="phone"}
  {#if request?.state==="declined"}
    <Heading title="Sign-in declined" text="Request a new sign-in to try again." focusable />
  {:else if request?.state==="expired" || request?.state==="consumed"}
    <Heading title="Request expired" text="Start a new sign-in to try again." focusable />
  {:else if failed}
    <Heading title="Check your connection" text="Waiting to reach your approval phone." focusable />
  {:else if sent}
    <Heading title={problem ? "Start a new sign-in" : "Finishing sign-in"} text={problem ? "This approval is no longer available." : "Your phone approved the request."} focusable />
  {:else if request}
    <Heading title="Approve on your phone" text={"Open Artisan Passwords on " + request.label + ". Approve the sign-in if this code matches."} focusable />
    <Well><code>{request.id.slice(0,12)}</code></Well>
  {:else}
    <Heading title="Two-step verification" text="Requesting approval from your phone…" focusable />
  {/if}
{:else}
  <Heading title="Two-step verification" text={recovery ? "Your sign-in recovery code turns off approval and disconnects the phone from sync. Link it again in Passwords." : "Enter the 6-digit code from your authenticator app."} focusable />
  <form method="dialog" novalidate onsubmit={yield* send}>
    <Field id="phone-code" label={recovery ? "Sign-in recovery code" : "Authenticator code"}
      type={recovery ? "password" : "text"} inputmode={recovery ? "text" : "numeric"}
      autocomplete={recovery ? "off" : "one-time-code"} spaced={!recovery} {busy}
      placeholder={recovery ? "AST-PHONE-…" : "123456"} bind:value={code} oninput={()=>edited=true}
      aria-describedby="phone-feedback" />
    <FeedbackLabel id="phone-feedback" feedback={problem && !edited ? Feedback.Error({message:"Check the code and try again."}) : Feedback.None()} />
  </form>
{/if}
<Well>
  {#if mode!=="phone"}<button type="button" disabled={busy} onclick={()=>change("phone")}>Use your phone</button>{/if}
  {#if request?.totp_enabled && mode!=="authenticator"}
    <button type="button" disabled={busy} onclick={()=>change("authenticator")}>Use your authenticator</button>
  {/if}
  {#if !recovery}
    <button type="button" disabled={busy} onclick={()=>change("recovery")}>Use a recovery code</button>
  {/if}
</Well>
