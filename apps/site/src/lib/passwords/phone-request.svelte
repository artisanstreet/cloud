<script lang="ts" effect>
  import { Effect } from "effect"
  import { Crypto, denied } from "@artisanstreet/passwords"
  import { assess, record, wait_seconds } from "@artisanstreet/passwords/review"
  import { match_of } from "@artisanstreet/passwords/matching"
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
  const match = $derived(match_of(challenge.id))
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
  const decline = (notice:string) => desk.handle(Effect.gen(function*(){
    const item=challenge
    yield* desk.platform.api.phone_answer(connection,item.id,null,null)
    yield* remember(item,false)
    desk.notify(notice)
    desk.phone=null
  }))
  const approve = () => desk.handle(Effect.gen(function*(){
    const item=challenge
    const remote=desk.platform.api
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
  const choose = (number:number) => number===match.answer ? approve() : decline("That number didn’t match, so the request was declined")
</script>

<Section title="Artisan Street">
  {#if decision._tag==="Handled"}
    <Row title="Request already answered" detail="Check the other device before starting a new sign-in." icon="shield-lock" />
  {:else if reviewing!==null}
    <Row title={title} detail={challenge.email} icon="shield-lock" />
    <Row title={challenge.requester} detail={challenge.country ? "Approximate location · " + challenge.country : "Location unavailable"} icon="device-laptop" />
    <div class="form">
      {#if decision._tag==="Check" || decision._tag==="Pause"}<p class="note">{decision.message}</p>{/if}
      <p class="note">Tap the number on your other screen. Decline if you didn’t start this.</p>
      {#if enable}<p class="note">This phone will be your second factor for Artisan Street. Keep your sign-in recovery code safe.</p>{/if}
      {#if disable}<p class="note">Artisan Street will stop asking this phone to approve new sign-ins.</p>{/if}
      <div class="numbers">
        {#each match.choices as number (number)}
          <Button disabled={desk.busy || remaining>0} onclick={yield* choose(number)}>{number}</Button>
        {/each}
      </div>
      {#if remaining}<p class="note">Review the request for {remaining}s before you choose.</p>{/if}
      <div class="actions">
        <Button disabled={desk.busy} onclick={yield* decline("Request declined")}>Decline</Button>
      </div>
    </div>
  {:else}
    <Row icon="shield-lock" title={title} detail={challenge.email} onclick={()=>reviewing=Date.now()} />
  {/if}
</Section>

<style>
  .numbers {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .numbers :global(button) {
    min-height: 56px;
    font-size: 20px;
  }
</style>
