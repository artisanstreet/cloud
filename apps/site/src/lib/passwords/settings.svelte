<script lang="ts" effect>
  import { Effect } from "effect"
  import { Crypto, invalid } from "@artisanstreet/passwords"
  import type { Session } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import { Page } from "./navigation.ts"
  import { store } from "./storage.ts"
  import PhoneSetup from "./phone-setup.svelte"
  import Connect from "./connect.svelte"
  import Button from "./ui/button.svelte"
  import Field from "./ui/field.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"

  let { desk, session }: { desk: Desk; session: Session } = $props()
  type Prompt = "password" | "forget" | "key" | "biometric" | null
  const forget_application = (id:string) => desk.handle(desk.persist({...session,preferences:{
    ...session.preferences,applications:(session.preferences.applications??[]).filter(item=>item.package!==id),
  }}))
  const link = $derived(session.preferences.connection)
  const devices = $derived(session.status?.devices ?? [])
  const name = $derived(link?.email ?? (desk.account?.profile_id === session.user.profile.id ? desk.account.email : "Artisan Street"))
  let prompt = $state<Prompt>(null)
  let password = $state("")
  let replacement = $state("")
  let repeated = $state("")
  let show_key = $state(false)
  let revoking = $state("")

  const reset = (next: Prompt = null) => {
    password = replacement = repeated = ""
    show_key = false
    prompt = next
  }
  const enroll = Effect.gen(function* () {
    yield* desk.attach(session,desk.connection(session.user))
    yield* desk.check_phone
  })
  const detach = (id: string) => desk.handle(Effect.gen(function* () {
    if (!link) return
    yield* desk.platform.api.revoke(link,id)
    revoking = ""
    if (id === link.device) {
      yield* desk.persist({ ...session, status:null, preferences:{...session.preferences, connection:null} })
      yield* desk.clear_unlock
      desk.offline = false
    } else yield* desk.refresh()
    desk.notify("Device disconnected")
  }))
  const interval = (event: Event) => {
    const minutes = event.target instanceof HTMLSelectElement ? Number(event.target.value) : 0
    const duration = ([1,5,15,30,60] as const).find(value => value === minutes)
    return duration ? desk.handle(desk.persist({ ...session, preferences:{...session.preferences,auto_lock:duration} })) : Effect.void
  }
  const verify = Effect.gen(function* () {
    yield* desk.confirm(password)
    password = ""
    if (prompt === "key") {
      show_key = true
      return
    }
    if (prompt === "password") {
      if (replacement !== repeated) return yield* invalid("The new passphrases don’t match.")
      const lock = yield* Crypto.lock(session.user,replacement)
      yield* desk.persist({ ...session, lock })
      desk.notify("Passphrase updated on this device")
    }
    if (prompt === "biometric" && desk.platform.biometric) {
      if (desk.enrolled) yield* desk.platform.biometric.remove
      else yield* desk.platform.biometric.store(Crypto.recovery_code(session.user))
      desk.enrolled = yield* desk.platform.biometric.enrolled
    }
    if (prompt === "forget") {
      if(link && desk.phone?.device===link.device)return yield* invalid("Turn off sign-in approval from a linked browser before removing this phone.")
      if (link) yield* desk.platform.api.revoke(link,link.device).pipe(Effect.catchTag("Denied",() => Effect.void))
      if (desk.platform.biometric && desk.enrolled) yield* desk.platform.biometric.remove
      if (desk.platform.device) yield* desk.platform.device.factor.remove
      if (desk.platform.device?.codes) yield* desk.platform.device.codes.clear
      yield* store(null,desk.saved?.version ?? null)
      yield* desk.clear_unlock
      desk.saved = null
      desk.enrolled = false
      desk.lock()
    }
    reset()
  })
  yield* desk.check_phone
</script>

<Section title="Sync">
  {#if link}
    <Row title={name} icon="refresh" detail={desk.offline ? "Sync paused" : desk.synced ? "Up to date" : "Changes on this device"}>
      {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(desk.refresh())}>Sync now</Button>{/snippet}
    </Row>
    <Row title="Link a device or review a request" icon="device-laptop" detail="Open the request link or paste it here." onclick={() => desk.go(Page.Request({reference:""}))} />
    <Row title="Your sharing code" detail={session.user.profile.id} icon="user">
      {#snippet action()}<Button icon="copy" aria-label="Copy sharing code" onclick={yield* desk.copy(session.user.profile.id,"Sharing code copied")} />{/snippet}
    </Row>
  {:else if desk.account}
    <Row title={desk.account.email} detail="Sync encrypted vaults with your Artisan account.">
      {#snippet action()}<Button tone="horizon" disabled={desk.busy} onclick={yield* desk.handle(enroll)}>Turn on sync</Button>{/snippet}
    </Row>
  {:else if desk.platform.account}
    <Row title="Only on this device" detail="Sign in to sync vaults and link other devices.">
      {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(desk.sign_in)}>Sign in</Button>{/snippet}
    </Row>
  {:else}
    <Connect {desk} {session} />
  {/if}
</Section>

{#if link && !desk.platform.popup}
  <PhoneSetup {desk} {session} />
{/if}

{#if link && devices.length}
  <Section title="Devices">
    {#each devices as device (device.id)}
      <Row icon="device-laptop" title={device.label + (device.id === link.device ? " · This device" : "")} detail={"Last used " + new Date(device.last_seen_at).toLocaleString()}>
        {#snippet action()}
          {#if device.id===desk.phone?.device}
            <span class="note">Approval phone</span>
          {:else if revoking === device.id}
            <Button tone="quiet" onclick={() => revoking = ""}>Cancel</Button>
            <Button tone="danger" disabled={desk.busy} onclick={yield* detach(device.id)}>Stop sync</Button>
          {:else}
            <Button onclick={() => revoking = device.id}>Disconnect</Button>
          {/if}
        {/snippet}
      </Row>
    {/each}
    {#if revoking}<div class="form"><p class="note">Disconnecting stops future sync. Saved copies will remain on the device. Rotate exposed passwords if it’s missing.</p></div>{/if}
  </Section>
{/if}

{#if desk.platform.archive}
  <Section title="Chrome extension">
    <Row title="Artisan Passwords for Chrome" icon="world" detail="Extract the ZIP. In chrome://extensions enable Developer mode, choose Load unpacked and select the extracted folder.">
      {#snippet action()}<a href={desk.platform.archive} download="artisan-passwords-chrome.zip">Download ZIP</a>{/snippet}
    </Row>
  </Section>
{/if}
<Section title="This device">
  <Row title="Appearance" icon={desk.dark ? "moon" : "sun"}>
    {#snippet action()}<Button onclick={yield* desk.theme}>{desk.dark ? "Use light mode" : "Use dark mode"}</Button>{/snippet}
  </Row>
  <Row title="Automatically lock" icon="lock" detail="After a period of inactivity">
    {#snippet action()}
      <Field label="Lock after" hidden>
        <select aria-label="Lock after" value={session.preferences.auto_lock} onchange={yield* interval(event)} disabled={desk.busy}>
          {#each [1,5,15,30,60] as minutes (minutes)}
            <option value={minutes}>{minutes} {minutes === 1 ? "minute" : "minutes"}</option>
          {/each}
        </select>
      </Field>
    {/snippet}
  </Row>
  {#if desk.platform.device}
    <Row title="Autofill" detail="Choose Artisan Passwords in your device settings." icon="key">
      {#snippet action()}<Button onclick={yield* desk.handle(desk.platform.device.autofill)}>Open settings</Button>{/snippet}
    </Row>
    {#each session.preferences.applications??[] as app (app.package)}
      <Row title={app.package} detail="Remembered autofill account">
        {#snippet action()}<Button onclick={yield* forget_application(app.package)}>Forget</Button>{/snippet}
      </Row>
    {/each}
  {/if}
  {#if desk.biometrics}
    <Row title="Biometric unlock" detail={desk.enrolled ? "On" : "Off"} icon="shield-lock" onclick={() => reset("biometric")} />
  {/if}
  <Row title="Change passphrase" icon="key" onclick={() => reset("password")} />
  <Row title="View recovery key" icon="shield-lock" onclick={() => reset("key")} />
  <Row title="Remove data from this device" icon="logout" onclick={() => reset("forget")} />
  {#if prompt}
    <div class="form">
      {#if prompt === "key" && show_key}
        {@const key = Crypto.recovery_code(session.user)}
        <p class="note">Anyone with this key can unlock a copy of your vaults. Keep it private.</p>
        <code>{key}</code>
        <div class="actions">
          <Button onclick={yield* desk.copy(key)}>Copy</Button>
          <Button tone="horizon" onclick={() => reset()}>Done</Button>
        </div>
      {:else}
        {#if prompt === "forget"}
          {#if desk.platform.device?.codes}
            <p class="note">All verification keys stored only on this phone will be erased. Keep the recovery codes from each website before continuing.</p>
          {/if}
          <p class="note">This deletes the encrypted copy on this device, including unsynced changes. Make an encrypted backup first. You’ll need your recovery key, another linked device or a backup to return.</p>
        {:else if prompt === "biometric"}
          <p class="note">{desk.enrolled ? "Use only your passphrase on this device." : "Allow this device’s biometrics to unlock all your vaults."}</p>
        {/if}
        <Field label="Current passphrase"><input type="password" autocomplete="current-password" bind:value={password} /></Field>
        {#if prompt === "password"}
          <Field label="New passphrase"><input type="password" autocomplete="new-password" bind:value={replacement} maxlength="1024" /></Field>
          <Field label="Confirm passphrase"><input type="password" autocomplete="new-password" bind:value={repeated} maxlength="1024" /></Field>
          <p class="note">This changes how you unlock this device. Existing backups still use the old passphrase.</p>
        {/if}
        <div class="actions">
          <Button tone="quiet" onclick={() => reset()}>Cancel</Button>
          <Button tone={prompt === "forget" ? "danger" : "horizon"} disabled={desk.busy || !password} onclick={yield* desk.handle(verify)}>
            {prompt === "forget" ? "Remove local data" : prompt === "password" ? "Change passphrase" : prompt === "key" ? "Show key" : desk.enrolled ? "Turn off" : "Turn on"}
          </Button>
        </div>
      {/if}
    </div>
  {/if}
</Section>
