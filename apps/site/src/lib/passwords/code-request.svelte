<script lang="ts" effect>
  import { Effect } from "effect"
  import { denied } from "@artisanstreet/passwords"
  import { inspect_code, resolve_target, seal_code, type Target } from "@artisanstreet/passwords/codes"
  import { lookup } from "@artisanstreet/passwords/exchange"
  import type { Desk } from "./desk.svelte.ts"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"

  let {desk,reference,device,target}:{desk:Desk;reference:string;device:string;target:Target}=$props()
  const vault=$derived(desk.vaults.find(v=>v.packet.access.vault===target.vault))
  const entry=$derived(vault?.vault.entries.find(e=>e.id===target.entry && !e.trashed))
  const login=$derived(entry?.fields.content._tag==="Login"?entry.fields.content:null)
  const grant=$derived(vault?.vault.browsers?.find(g=>g.id===target.grant))
  const decide=(approve:boolean)=>desk.handle(Effect.gen(function*(){
    const remote=desk.platform.api
    const connection=desk.current?.preferences.connection
    if(!connection)return
    if(!approve){
      yield* remote.decide(connection,reference,null)
      desk.incoming=null
      desk.notify("Request declined")
      return
    }
    const reviewed=vault?.packet.signature
    const service=desk.platform.device?.codes
    if(!reviewed || !service)return yield* denied("Use the phone where you set up this verification key.")
    yield* desk.refresh()
    const session=desk.current
    if(!session?.status || !desk.synced || reviewed!==vault?.packet.signature || session.status.device!==connection.device)return yield* denied("The vault changed. Review the request again.")
    const request=yield* lookup(remote,connection,reference)
    const checked=yield* inspect_code(session.user,session.status,request,Date.now())
    const choice=yield* resolve_target(session,checked.code,checked.device.id,Date.now())
    if(!(yield* service.has(choice.key)))return yield* denied("This verification key belongs to another phone.")
    const result=yield* service.use(choice.key,choice.site??choice.entry.fields.title,true)
    if(session!==desk.current || reference!==desk.incoming?.id)return
    yield* desk.refresh()
    const current=desk.current
    if(!current?.status || !desk.synced || reviewed!==vault?.packet.signature)return yield* denied("The vault changed. Review the request again.")
    const final=yield* inspect_code(current.user,current.status,request,Date.now())
    yield* resolve_target(current,final.code,final.device.id,Date.now())
    const box=yield* seal_code(current.user,request,result,Date.now())
    yield* remote.decide(connection,reference,box)
    desk.incoming=null
    desk.notify("Verification code sent")
  }))
</script>

<Section title="Send a verification code?">
  <Row title={entry?.fields.title??"Sync this vault to review the login"} detail={login?.username} icon="shield-lock" />
  {#if login?.website}<Row title={login.website} detail={device} icon="world" />{:else}<Row title={device} icon="device-laptop" />{/if}
  {#if grant}<Row title={grant.agent} detail={grant.thread} icon="bot-id" />{/if}
  <div class="form">
    <p class="note">Only approve a sign-in you just started. This sends one code to the requesting device.</p>
    <div class="actions">
      <Button disabled={desk.busy} onclick={yield* decide(false)}>Decline</Button>
      <Button tone="horizon" disabled={desk.busy || !login?.authenticator || (!!target.grant && !grant)} onclick={yield* decide(true)}>Send code</Button>
    </div>
  </div>
</Section>
