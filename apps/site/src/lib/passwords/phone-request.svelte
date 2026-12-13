<script lang="ts" effect>
  import { Effect } from "effect"
  import { Crypto, denied } from "@artisanstreet/passwords"
  import { assess, record, wait_seconds } from "@artisanstreet/passwords/review"
  import { phone_message } from "@artisanstreet/passwords/protocol"
  import type { Challenge, Connection } from "@artisanstreet/passwords/api"
  import type { Desk } from "./desk.svelte.ts"
  import type { Device } from "./platform.ts"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"
  import Section from "./ui/section.svelte"

  let { desk, device, connection, challenge }: {desk:Desk;device:Device;connection:Connection;challenge:Challenge} = $props()
  const enable = $derived(challenge.action==="enable")
  const disable = $derived(challenge.action==="disable")
  const provider = $derived(challenge.action==="email" ? "email" : challenge.action==="github" ? "GitHub" : "Google")
  const title = $derived(enable ? "Enable sign-in approval" : disable ? "Turn off sign-in approval" : "Sign in with " + provider)
  let reviewing = $state<number|null>(null)
  const observations=$derived(desk.current?.preferences.observations??[])
  const decision=$derived(assess(observations,challenge,reviewing??desk.now))
  const remaining=$derived(wait_seconds(decision,reviewing,desk.now))
  const remember=(item:Challenge,approved:boolean)=>Effect.gen(function*(){
    const session=desk.current
    if(!session || session.preferences.connection?.device!==connection.device)return
    const observations=record(session.preferences.observations??[],item,approved,Date.now())
    yield* desk.persist({...session,preferences:{...session.preferences,observations}}).pipe(
      Effect.catch(()=>Effect.sync(()=>{desk.error="The request was answered, but Passwords couldn’t save your review on this phone."}))
    )
  })
  const respond = (approved:boolean) => desk.handle(Effect.gen(function*(){
    const item=challenge
    const remote=desk.platform.api
    if(!approved){
      yield* remote.phone_answer(connection,item.id,null,null)
      yield* remember(item,false)
      desk.notify("Request declined")
      desk.phone=null
      return
    }
    if(reviewing===null || decision._tag==="Handled" || wait_seconds(decision,reviewing,Date.now())>0 || Date.parse(item.expires_at)<=Date.now())
      return yield* denied("Review the request on this phone before approving.")
    if(!desk.biometrics)return yield* denied("Set up biometrics on your phone first.")
    const opening=enable
    const closing=disable
    const factor=device.factor
    const signer=opening ? yield* Crypto.create_identity : yield* Crypto.recover(yield* factor.unlock(closing))
    yield* Effect.gen(function*(){
      if(opening)yield* factor.store(Crypto.recovery_code(signer))
      if(!opening && signer.profile.id!==item.factor_id)return yield* denied("This phone’s sign-in key changed. Use your recovery code.")
      if(desk.current?.preferences.connection?.device!==connection.device || desk.phone?.challenge?.id!==item.id)
        return yield* denied("This request is no longer available.")
      const signature=yield* Crypto.sign(signer,"phone",phone_message(item))
      yield* remote.phone_answer(connection,item.id,signature,opening?signer.profile:null)
      yield* remember(item,true)
      if(closing)yield* factor.remove
      desk.notify(opening?"Sign-in approval enabled":closing?"Sign-in approval turned off":"Sign-in approved")
      desk.phone=null
    }).pipe(Effect.ensuring(Effect.sync(()=>Crypto.forget_identity(signer))))
  }))
</script>

<Section title="Artisan Street">
  {#if decision._tag==="Handled"}
    <Row title="Request already answered" detail="Check the other device before starting a new sign-in." icon="shield-lock" />
  {:else if reviewing!==null}
    <Row title={title} detail={challenge.email} icon="shield-lock" />
    <Row title={challenge.requester} detail={challenge.country ? "Approximate location · " + challenge.country : "Location unavailable"} icon="device-laptop" />
    <div class="form">
      {#if decision._tag==="Check" || decision._tag==="Pause"}<p class="note">{decision.message}</p>{/if}
      <p class="note">Only approve a request you started. Check that both screens show this code.</p>
      <code>{challenge.id.slice(0,12)}</code>
      {#if enable}<p class="note">This phone will be your second factor for Artisan Street. Keep your sign-in recovery code safe.</p>{/if}
      {#if disable}<p class="note">Artisan Street will stop asking this phone to approve new sign-ins.</p>{/if}
      <div class="actions">
        <Button disabled={desk.busy} onclick={yield* respond(false)}>Decline</Button>
        <Button tone="horizon" disabled={desk.busy || remaining>0} onclick={yield* respond(true)}>{remaining?"Review for "+remaining+"s":"Approve with biometrics"}</Button>
      </div>
    </div>
  {:else}
    <Row icon="shield-lock" title={title} detail={challenge.email} onclick={()=>reviewing=Date.now()} />
  {/if}
</Section>
