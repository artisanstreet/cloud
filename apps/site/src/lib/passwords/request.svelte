<script lang="ts" effect>
  import { Effect } from "effect"
  import { untrack } from "svelte"
  import { SvelteMap, SvelteSet } from "svelte/reactivity"
  import { activity, candidate, code_policy, complete, follows } from "@artisanstreet/passwords/agent"
  import { Crypto, Secret, denied, invalid, owner_of, description, member_role, variable_name } from "@artisanstreet/passwords"
  import { verify_request, approve_unlock } from "@artisanstreet/passwords/unlock"
  import {connect,match_code,receive_project} from "@artisanstreet/passwords/handoff"
  import { lookup, approve_device, type Request } from "@artisanstreet/passwords/exchange"
  import { prepare, private_project, staging, preview } from "@artisanstreet/passwords/provision"
  import { environment_secrets, blocked_variable, infer_format } from "@artisanstreet/passwords/project"
  import type { Local, Session } from "@artisanstreet/passwords/session"
  import { retrieve } from "./code.ts"
  import { Page } from "./navigation.ts"
  import type { Desk } from "./desk.svelte.ts"
  import Field from "./ui/field.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"

  let { desk, session, reference }: { desk: Desk; session: Session; reference: string } = $props()
  const connection = $derived(session.preferences.connection)
  let text = $state(untrack(() => reference))
  let target_device = $state("")
  let request = $state.raw<Request | null>(null)
  let password = $state("")
  let selected = $state("")
  let minutes = $state(0)
  let connect_scripts = $state(false)
  let remember = $state(false)
  let codes = $state(false)
  let account = $state("")
  const accounts = $derived.by(() => {
    const pending=request
    const action=pending?.intent
    const device=connection?.device
    const actor=session.user.profile.id
    if (!pending || !device || action?._tag !== "Website" || !desk.platform.popup || action.site !== desk.website) return []
    return desk.vaults.flatMap(vault=>vault.vault.entries.flatMap(entry=>{
      const access=vault.packet.access
      if(member_role(access,actor)==="Viewer")return []
      const policy = candidate(action,access,entry)
      const scope={entry,access,actor,device,browsers:vault.vault.browsers??[]}
      if((action.action==="factor" || action.proof) && !desk.tickets.some(ticket=>follows(ticket,pending,{...scope,tab:ticket.tab},desk.now)))return []
      return policy==="Never" ? [] : [{entry,vault,policy,scope,code:code_policy(access,entry),id:access.vault+"/"+entry.id}]
    }))
  })
  const chosen = $derived(accounts.find(value=>value.id===account) ?? (accounts.length===1 ? accounts[0] : undefined))
  let uploaded = $state.raw<readonly Secret[]>([])
  const phone_code=$derived(request?.intent._tag==="Website" && request.intent.action==="factor" && chosen?.entry.fields.content._tag==="Login" && chosen.entry.fields.content.authenticator?.owner===session.user.profile.id)
  const direct=$derived(!!desk.platform.popup && (phone_code || (request?.intent._tag==="Website" && request.intent.action==="login" && !request.intent.proof && !remember && !codes)))
  let proposed=$state.raw<Local|null>(null)
  const isolated=$derived(!!proposed && proposed.packet.access.vault===selected)
  const local = $derived(isolated ? proposed:desk.vaults.find(vault => vault.packet.access.vault === selected))
  const initial = $derived(local && request?.intent._tag === "Environment" ? preview(local,request.intent,uploaded) : null)
  const setup = $derived(request?.intent._tag === "Environment" && !!request.intent.setup && local && local.packet.access.policy.credentials !== "Never" && member_role(local.packet.access,session.user.profile.id) !== "Viewer")
  const fresh = $derived(setup && initial && !initial.rows.length)
  let extra = $state.raw<readonly string[]>([])
  let variable = $state("")
  const values = new SvelteMap<string,string>()
  const literal = new SvelteSet<string>()
  const revealed = new SvelteSet<string>()
  const clear_values = () => {
    values.clear()
    literal.clear()
    revealed.clear()
    extra = []
    variable = ""
  }
  const missing = $derived(!setup ? [] : fresh ? extra : initial?.rows.filter(row => row.status === "Missing" && row.allowed !== "Never").map(row=>row.variable) ?? [])
  const entered = $derived.by(() => {
    const target=request?.intent
    if(target?._tag !== "Environment")return []
    return missing.flatMap(name => {
      const value = values.get(name)
      if(value === undefined)return []
      return [Secret.make({project:target.project,environment:target.environment,variable:name,value,format:literal.has(name) ? "string" : infer_format(value)})]
    })
  })
  const plan = $derived(local && request?.intent._tag === "Environment" && entered.length ? preview(local,request.intent,[...uploaded,...entered]) : initial)
  const set_value = (name:string, value:string) => {
    if(value)values.set(name,value)
    else values.delete(name)
  }
  const generate = (name:string) => desk.handle(Effect.gen(function* () {
    const token = yield* Crypto.token
    if(missing.includes(name) && !values.has(name))values.set(name,token)
  }))
  const add = Effect.gen(function* () {
    const name = variable.trim()
    if(!variable_name.test(name) || blocked_variable.test(name))return yield* invalid("Choose a valid environment variable name.")
    if(extra.includes(name))return yield* invalid("That variable is already listed.")
    extra = [...extra,name]
    variable = ""
  })
  const remove = (name:string) => {
    extra = extra.filter(item => item !== name)
    values.delete(name)
    literal.delete(name)
    revealed.delete(name)
  }
  const ongoing = $derived(plan?.ongoing && local && owner_of(local.packet.access) === session.user.profile.id)
  const blocked = $derived((request?.intent._tag === "Environment" && (!plan?.valid || missing.length !== entered.length || (fresh && !!variable.trim()))) || (request?.intent._tag === "Website" && !chosen))
  let comparison=$state("")
  const load = Effect.gen(function* () {
    if (!connection) return yield* denied("Connect to Artisan Street to review this request.")
    let next = yield* lookup(desk.platform.api,connection,text)
    if(next.intent._tag==="Delivery")return yield* denied("Start setup from your agent.")
    if(next.intent._tag==="Handoff"){
      if(desk.platform.popup)return yield* denied("Open this approval in a full Passwords window.")
      const link=connection
      const approval=yield* connect(desk.platform.api,link,next)
      const started=desk.page
      comparison=match_code(approval)
      next=yield* Effect.gen(function*(){
        const deadline=Date.now()+300000
        while(Date.now()<deadline && desk.page===started && desk.current?.preferences.connection?.device===link.device){
          yield* Effect.sleep(1500)
          const received=yield* receive_project(desk.platform.api,link,approval)
          if(received)return received
        }
        return yield* denied("The setup request expired. Ask your agent to start again.")
      }).pipe(Effect.ensuring(Effect.sync(()=>comparison="")))
      if(desk.page!==started)return
    }
    const intent = next.intent
    if (intent._tag==="Code") return yield* denied("Review this verification request directly on your phone.")
    if (desk.platform.popup && (intent._tag!=="Website" || desk.website!==intent.site))
      return yield* denied("Review only website requests for this tab. Open Passwords in a full window for other requests.")
    if (intent._tag==="Website" && desk.platform.agents){
      desk.tickets=yield* desk.platform.agents.list
      account=""
      remember=codes=false
    }
    if(intent._tag==="Unlock"){
      if(!desk.platform.device || !desk.enrolled || !session.status) return yield* denied("Open this request on a phone with biometric unlock enabled.")
      target_device=(yield* verify_request(session.user,yield* desk.platform.api.status(connection),next,Date.now())).label
    }
    if (intent._tag === "Environment") {
      const matches = desk.vaults.filter(vault => environment_secrets(vault.vault.entries,intent.project,intent.environment).length)
      clear_values()
      uploaded = yield* staging(next)
      proposed=yield* private_project(session,next,uploaded,Date.now())
      const suggested=matches.length===1?matches[0]:proposed ?? (desk.vaults.length===1?desk.vaults[0]:null)
      selected = suggested?.packet.access.vault ?? ""
      connect_scripts=!!intent.scripts?.length
      minutes = proposed && selected===proposed.packet.access.vault ? Math.min(intent.duration,480):0
    }
    request = next
  })
  const close = () => {
    if(desk.incoming?.id===request?.exchange.id)desk.incoming=null
    if(desk.browser_request===request?.exchange.id)desk.browser_request=null
    desk.deferred=null
    if (location.search.includes("resume=1")) desk.platform.clear_authorization?.()
    else if (location.hash.startsWith("#request=")) desk.platform.clear_request()
    desk.list()
  }
  const decide = (approve: boolean, biometric = false) => desk.handle(Effect.gen(function* () {
    const link = connection
    const pending = request
    if (!link || !pending) return
    const { intent, exchange } = pending
    const remote = desk.platform.api
    if (!approve) {
      yield* remote.decide(link,exchange.id,null)
      close()
      desk.notify("Request declined")
      return
    }
    const identity = chosen
    const reviewed = local?.packet.signature
    const target = selected
    const duration = ongoing ? minutes : 0
    const attach_scripts = connect_scripts
    const supplied = entered
    const consent={credentials:remember,factors:codes}
    if(!direct) yield* desk.confirm(password,biometric)
    password = ""
    yield* desk.refresh()
    if (desk.current?.preferences.connection?.device !== link.device || request !== pending || desk.page._tag !== "Request") return
    if(intent._tag==="Code" || intent._tag==="Handoff" || intent._tag==="Delivery")return yield* denied("Review this request on the original device.")
    if(intent._tag==="Unlock"){
      const latest=desk.current
      if(!biometric||!latest?.status||!desk.platform.device)return yield* denied("Use biometric verification on your phone.")
      yield* approve_unlock(remote,link,latest.user,latest.status,pending,Date.now())
      close()
      desk.notify("Unlock approved")
      return
    }
    if (intent._tag === "Device") {
      yield* approve_device(remote,link,session.user,pending)
      close()
      desk.notify("Device linked")
      yield* desk.refresh()
      return
    }
    if (intent._tag === "Website") {
      if (!desk.platform.agents || !chosen || !identity || chosen.vault.packet.signature !== identity.vault.packet.signature ||
          chosen.id !== identity.id) return yield* denied("Review the selected login again.")
      const agents=desk.platform.agents
      const login=chosen.entry.fields.content
      let phone
      if(intent.action==="factor" && login._tag==="Login" && login.authenticator){
        const previous=desk.tickets.find(ticket=>chosen && follows(ticket,pending,{...chosen.scope,tab:ticket.tab},Date.now()))
        if(!previous)return yield* denied("Start a new login in this tab.")
        phone=yield* retrieve(desk,chosen.scope.access.vault,chosen.entry,previous.grant.id)
        if(!chosen || chosen.id!==identity.id || chosen.vault.packet.signature!==identity.vault.packet.signature) return yield* denied("The login changed. Try again.")
      }
      const choice=chosen
      const current=desk.current
      const confirmed=yield* lookup(remote,link,exchange.id)
      if(desk.current!==current || confirmed.exchange.id!==pending.exchange.id)return yield* denied("The request changed. Review it again.")
      const {ticket,prior}=yield* agents.fill(pending,choice.scope,{credentials:consent.credentials && choice.policy==="Always",factors:consent.factors && choice.code==="Always"},phone)
      if(desk.current!==current)return
      desk.selected.id = choice.scope.access.vault
      yield* desk.update(activity(pending,choice.entry,prior,ticket))
      if (!desk.synced || desk.page._tag!=="Request" || !desk.current){
        if(ticket)yield* agents.remove(ticket.grant.id)
        return
      }
      yield* remote.decide(link,exchange.id,yield* complete(pending,ticket))
      desk.tickets = yield* agents.list
      close()
      desk.notify("Filled for " + intent.agent)
      return
    }
    if (!local || !reviewed || target !== selected || reviewed !== local.packet.signature) return yield* invalid("The vault changed during review. Confirm the variables again.")
    const creating=isolated && proposed
    if(creating && environment_secrets(desk.vaults.flatMap(vault=>vault.vault.entries),intent.project,intent.environment).length)
      return yield* invalid("This project was added on another device. Open the request again.")
    const approving=creating?{...desk.current,vaults:[...desk.current.vaults,creating]}:desk.current
    const { next, box } = yield* prepare(approving,target,pending,duration,Date.now(),attach_scripts,supplied)
    yield* desk.save(next)
    if (!desk.synced || desk.page._tag !== "Request" || !desk.current) return
    yield* remote.decide(link,exchange.id,box)
    desk.selected.id = target
    close()
    desk.notify(duration ? "Project access granted" : "Project access approved once")
  }))
  const automatic = Effect.gen(function* () {
    while (desk.busy) yield* Effect.sleep(100)
    if (connection && reference && !request && text === reference) yield* desk.handle(load)
  })
  yield* automatic
</script>

{#if !connection}
  <Section title="Review request">
    <Row title="Set up sync to approve requests" onclick={() => desk.go(Page.Section({name:"Settings"}))} />
  </Section>
{:else if comparison}
  <Section title="Connect your agent">
    <Row title="Compare these numbers" detail="Confirm in your agent client only if these numbers match.">
      <code>{comparison}</code>
    </Row>
    <div class="form">
      <p class="note">You’ll review the project and its variables here before granting access.</p>
      <div class="actions"><Button onclick={close}>Cancel</Button></div>
    </div>
  </Section>
{:else if !request}
  <Section title="Review request">
    <div class="form">
      <Field label="Request link"><input type="text" autocomplete="off" bind:value={text} spellcheck="false" /></Field>
      <div class="actions">
        <Button onclick={close}>Cancel</Button>
        <Button tone="horizon" disabled={desk.busy || !text} onclick={yield* desk.handle(load)}>Review</Button>
      </div>
    </div>
  </Section>
{:else}
  {@const intent = request.intent}
  {@const biometric_only = intent._tag==="Unlock" || (intent._tag==="Device" && desk.enrolled && desk.platform.device)}
  <Section title={intent._tag==="Unlock" ? "Unlock a device" : intent._tag === "Device" ? "Link a device" : intent._tag === "Website" ? "Browser access" : "Project access"}>
    {#if intent._tag==="Unlock"}
      <Row icon="device-laptop" title={target_device} detail="This unlocks your linked device and gives it access to your saved vaults." />
      <div class="form">
        <p class="note">Approve only if you asked to unlock this device and both codes match.</p>
        <code>{request.exchange.id.slice(0,12)}</code>
      </div>
    {:else if intent._tag === "Device"}
      <Row icon="device-laptop" title={intent.label} detail="Full access to your account’s synced vaults, including all passwords, verification keys and future changes." />
      <div class="form">
        <p class="note">Only approve a device you control. Check that this code matches the one shown on that device.</p>
        <code>{request.exchange.id.slice(0,12)}</code>
      </div>
    {:else if intent._tag === "Website"}
      <Row icon="bot-id" title={intent.agent} detail={intent.thread} />
      <Row icon="world" title={intent.site} detail={intent.action==="login" ? "Fill login" : "Fill verification code only"} />
      {#if accounts.length===1 && chosen}
        <Row icon="key" title={chosen.entry.fields.title} detail={description(chosen.entry.fields.content)+" · "+chosen.vault.vault.name} />
      {/if}
      <div class="form">
        {#if !desk.platform.popup || desk.website !== intent.site}
          <p class="note">Open Artisan Passwords from the Chrome toolbar on this exact website. Choose Review agent request and paste this code.</p>
          <code>{request.exchange.id}</code>
          <Button onclick={yield* desk.copy(request.exchange.id)}>Copy request code</Button>
        {:else if !accounts.length}
          <p class="note">{intent.action==="factor" || intent.proof ? "This request needs the same tab and account as the recent sign-in. Ask the agent to start a fresh login if the session has ended." : "No matching login allows this request. Check the website, saved credentials and agent permissions. Agent fills require a vault you can edit."}</p>
        {:else}
          {#if accounts.length>1}
            <Field label="Account">
              <select bind:value={account} disabled={desk.busy} onchange={()=>{remember=codes=false}}>
                <option value="">Choose a login</option>
                {#each accounts as choice (choice.id)}
                  <option value={choice.id}>{choice.entry.fields.title} · {description(choice.entry.fields.content)} · {choice.vault.vault.name}</option>
                {/each}
              </select>
            </Field>
          {/if}
          <p class="note">The requester supplied the name and thread. Anyone controlling this tab can read filled fields.</p>
          {#if intent.action==="login" && !intent.proof}
            {#if chosen?.policy==="Always"}
              <label class="check"><input type="checkbox" disabled={desk.busy} bind:checked={remember} />Allow logins here for 15 minutes or until lock.</label>
            {/if}
            {#if chosen?.code==="Always"}
              <label class="check"><input type="checkbox" disabled={desk.busy} bind:checked={codes} />Allow one verification code within five minutes of each approved login in this tab.</label>
            {:else if chosen?.code==="Ask"}
              <p class="note">Approve verification codes separately.</p>
            {/if}
          {/if}
        {/if}
        {#if direct}
          <div class="actions">
            <Button disabled={desk.busy} onclick={yield* decide(false)}>Decline</Button>
            <Button tone="horizon" disabled={desk.busy || blocked} onclick={yield* decide(true)}>{phone_code?"Ask phone":"Approve fill"}</Button>
          </div>
        {/if}
      </div>
    {:else if intent._tag==="Environment"}
      <Row icon="bot-id" title={intent.agent} detail={intent.thread} />
      <Row icon="folder-code" title={intent.project} detail={intent.environment} />
      <div class="form">
        <Field label="Vault">
          <select bind:value={selected} disabled={desk.busy} onchange={()=>{minutes=0;clear_values()}}>
            <option value="">Choose a vault</option>
            {#if proposed}<option value={proposed.packet.access.vault}>New private vault · {proposed.vault.name}</option>{/if}
            {#each desk.vaults as vault (vault.packet.access.vault)}
              <option value={vault.packet.access.vault}>{vault.vault.name}</option>
            {/each}
          </select>
        </Field>
        <p class="note">The requester supplied the name and thread above. Anyone who can change or run the requesting code may read these values.</p>
        {#if isolated}
          <p class="note">Only you will be a member. This vault allows ongoing credential grants, including for later items. Agents cannot request verification codes here. Your other vaults keep their settings.</p>
        {:else if uploaded.length || missing.length || fresh}<p class="note">New variables will be saved in this vault. Existing values stay unchanged. Everyone in the vault can read imported variables.</p>{/if}
        {#if intent.scripts?.length}
          <label class="check"><input type="checkbox" disabled={desk.busy} bind:checked={connect_scripts} />Use Passwords with {intent.scripts.map(name=>"pnpm "+name).join(", ")}</label>
          <p class="note">This updates the selected scripts in package.json. Keep using the same commands. To undo, run <code>pnpm exec artisan-passwords restore-scripts</code>.</p>
        {/if}
        {#if intent.duration && ongoing}
          <Field label="Access">
            <select bind:value={minutes} disabled={desk.busy}>
              <option value={0}>This run only</option>
              {#each Array.from(new Set([15,60,480,1440,10080,43200,intent.duration])).filter(time => time <= intent.duration).sort((a,b)=>a-b) as time (time)}
                <option value={time}>Until {new Date(desk.now + time * 60000).toLocaleString([], {dateStyle:"medium",timeStyle:"short"})}</option>
              {/each}
            </select>
          </Field>
          {#if minutes}<p class="note">This also grants access to future changes to the listed values. Revoke access in People & agents.</p>{/if}
        {:else if intent.duration && plan?.valid}
          <p class="note">Approval applies to this run. Only the owner can grant ongoing access, and each variable must allow Always.</p>
        {/if}
      </div>
      {#if local}
        {#each initial?.rows ?? [] as row (row.variable)}
          {#if !missing.includes(row.variable)}
            <Row title={row.variable} detail={row.status + " · " + row.allowed} />
          {/if}
        {:else}
          {#if !fresh}<Row title="No variables in this environment" />{/if}
        {/each}
      {/if}
    {/if}
  </Section>
  {#if fresh || missing.length}
    <Section title={fresh ? "New variables" : "Missing variables"}>
      <div class="form">
        <p class="note">Enter the values here. Generate a random key only for secrets your app creates. Approval gives this project access to the values.</p>
        {#if fresh && extra.length < 128}
          <Field label="Variable name"><input disabled={desk.busy} bind:value={variable} autocomplete="off" spellcheck="false" maxlength="120" placeholder="SESSION_SECRET" /></Field>
          <div class="actions"><Button disabled={desk.busy || !variable.trim()} onclick={yield* desk.handle(add)}>Add variable</Button></div>
        {/if}
      </div>
      {#each missing as name (name)}
        {@const value = values.get(name)}
        <div class="form">
          <Field label={name}>
            {#if revealed.has(name)}
              <textarea value={value ?? ""} maxlength="262144" disabled={desk.busy} autocomplete="off" spellcheck="false" oninput={e => set_value(name,e.currentTarget.value)}></textarea>
            {:else}
              <input type="password" maxlength="262144" value={value ?? ""} disabled={desk.busy} autocomplete="off" spellcheck="false" oninput={e=>set_value(name,e.currentTarget.value)} />
            {/if}
          </Field>
          {#if value && infer_format(value)==="json"}
            <label class="check"><input type="checkbox" disabled={desk.busy} checked={!literal.has(name)} onchange={e=>e.currentTarget.checked ? literal.delete(name) : literal.add(name)} />Read as JSON in the SDK</label>
          {/if}
          <div class="controls">
            <Button icon="eye" aria-pressed={revealed.has(name)} disabled={desk.busy} onclick={()=>revealed.has(name) ? revealed.delete(name) : revealed.add(name)}>{revealed.has(name)?"Hide":"Show"}</Button>
            {#if value===undefined}
              <Button icon="refresh" disabled={desk.busy} onclick={yield* generate(name)}>Generate</Button>
              <Button disabled={desk.busy} onclick={()=>values.set(name,"")}>Use empty string</Button>
            {:else if value===""}
              <Button disabled={desk.busy} onclick={()=>values.delete(name)}>Undo empty string</Button>
            {/if}
            {#if fresh}<Button icon="trash" tone="quiet" aria-label={"Remove " + name} disabled={desk.busy} onclick={()=>remove(name)} />{/if}
          </div>
        </div>
      {/each}
    </Section>
  {/if}
  {#if !direct}
  <Section title="Confirm access">
    <div class="form">
      {#if !biometric_only}<Field label="Passphrase"><input type="password" autocomplete="current-password" bind:value={password} /></Field>{/if}
      <div class="actions">
        <Button disabled={desk.busy} onclick={yield* decide(false)}>Decline</Button>
        {#if desk.enrolled}
          <Button tone={biometric_only ? "horizon":"secondary"} disabled={desk.busy || blocked} onclick={yield* decide(true,true)}>Approve with biometrics</Button>
        {/if}
        {#if !biometric_only}
        <Button tone="horizon" disabled={desk.busy || !password || blocked} onclick={yield* decide(true)}>
          {intent._tag === "Device" ? "Link device" : intent._tag==="Website" ? "Approve fill" : ongoing && minutes ? "Grant access" : "Approve once"}
        </Button>
        {/if}
      </div>
    </div>
  </Section>
  {/if}
{/if}
