<script lang="ts" effect>
  import { Effect, Schema } from "effect"
  import { encode } from "uqr"
  import { Crypto, decode, invalid } from "@artisanstreet/passwords"
  import { detached, restore, Snapshot } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import { read_file } from "./storage.ts"
  import { focus_within } from "./focus.svelte.ts"
  import Outline from "../landing/outline.svelte"
  import Qr from "../settings/qr.svelte"
  import Install from "./install.svelte"
  import Passphrase from "./passphrase.svelte"
  import Section from "./ui/section.svelte"
  import Button from "./ui/button.svelte"
  import Field from "./ui/field.svelte"
  import Row from "./ui/row.svelte"
  import wordmark_raw from "../assets/wordmark.svg?raw"

  const wordmark = wordmark_raw.replace('role="img" aria-label="Artisan"', 'aria-hidden="true" focusable="false"')

  let { desk }: { desk: Desk } = $props()
  type Step = "start" | "create" | "pair" | "recover" | "backup"
  let step = $state<Step>("start")
  let password = $state("")
  let confirm = $state("")
  let code = $state("")
  let kit = $state.raw<{ user: Crypto.Identity; lock: Crypto.Lock } | null>(null)
  let saved = $state(false)
  let file = $state<FileList>()
  let sync = $state(false)
  let main = $state<HTMLElement | null>(null)
  const request = $derived(desk.pending ? desk.platform.site + "/passwords#request=" + desk.pending.exchange.id : "")
  const existing = $derived(desk.account?.profile_id)
  const view = $derived(
    !desk.ready
      ? "loading"
      : desk.pending?.intent._tag === "Unlock"
        ? "unlock"
        : request
          ? "request"
          : kit
            ? "kit"
            : step,
  )
  let previous_view: string | null = null
  $effect(() => {
    const current = view
    if (previous_view !== null && previous_view !== "loading" && previous_view !== current) {
      void focus_within(() => main?.querySelector("section"))
    }
    previous_view = current
  })
  const check = (password: string, confirm: string) => Effect.gen(function* () {
    if (password !== confirm) return yield* invalid("The passphrases don’t match.")
    yield* Crypto.check_passphrase(password)
  })
  const navigate = (next: Step) => {
    desk.error = ""
    password = confirm = code = ""
    kit = null
    desk.pending = null
    saved = false
    sync = !!desk.account && (next === "recover" || !existing)
    step = next
  }
  const submit = () => desk.handle(Effect.gen(function* () {
    if (step === "start") return yield* desk.unlock(password)
    if (step === "backup") {
      const chosen = file?.[0]
      if (!chosen) return yield* invalid("Choose an encrypted Passwords backup.")
      const bytes = yield* read_file(chosen, 128000000)
      const snapshot = yield* decode(Schema.fromJsonString(Snapshot), new TextDecoder().decode(bytes), "Choose a valid Passwords backup.")
      if (code) yield* check(password, confirm)
      const user = code ? yield* Crypto.recover(code) : yield* Crypto.unlock(snapshot.lock, password)
      const restored = detached(yield* restore(user, snapshot))
      const session = { ...restored, lock: code ? yield* Crypto.lock(user, password) : restored.lock }
      yield* desk.persist(session,false)
      yield* desk.enter(session)
      return
    }
    yield* check(password, confirm)
    if (step === "pair") {
      yield* desk.start_pair
      return
    }
    if (step === "recover") {
      const user = yield* Crypto.recover(code)
      const lock = yield* Crypto.lock(user, password)
      if (desk.saved) {
        const session = { ...yield* restore(user, desk.saved), lock }
        yield* desk.persist(session,false)
        yield* desk.enter(session)
        return
      }
      if (!desk.platform.account) return yield* desk.setup(user,lock,false,false)
      if (!desk.account?.profile_id) return yield* invalid("Sign in to the Artisan account you used for sync, or open an encrypted backup.")
      yield* desk.setup(user, lock, false, true)
      return
    }
    if (kit) {
      if (!saved) return yield* invalid("Save the recovery key before continuing.")
      yield* desk.setup(kit.user, kit.lock, true, sync)
      return
    }
    const user = yield* Crypto.create_identity
    kit = { user, lock: yield* Crypto.lock(user, password) }
  }))
  const keydown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.isComposing) {
      event.preventDefault()
      event.target.closest("main")?.querySelector<HTMLButtonElement>("button[data-submit]")?.click()
    }
  }
  const save_key = (key: string) => desk.download("Artisan Passwords recovery key.txt", new Blob(["Artisan Passwords\n\n" + key + "\n\nKeep this key private. It unlocks your encrypted backup or synced vaults.\n"], {type: "text/plain"}))
  const review = Effect.gen(function* () {
    yield* Effect.sleep(2000)
    if (desk.pending && !desk.busy && !desk.error) yield* desk.handle(desk.poll(password))
  })
  yield* Effect.forever(review)
</script>

<svelte:window onkeydown={keydown} />
<main id="main-content" class="gate" tabindex="-1" bind:this={main} aria-busy={desk.busy}>
  <Outline responsive radius={20} />
  <div class="brand">
    <div class="controls"><span class="wordmark" aria-hidden="true">{@html wordmark}</span><h1>Artisan Passwords</h1></div>
    <Button icon={desk.dark ? "sun" : "moon"} tone="quiet" aria-label={desk.dark ? "Light mode" : "Dark mode"} onclick={yield* desk.theme} />
  </div>
  {#if !desk.ready}
    <p>{desk.error || "Opening Passwords…"}</p>
  {:else if desk.pending?.intent._tag==="Unlock"}
    <Section title="Unlock with your phone">
      <div class="form">
        <p class="note">Open Artisan Passwords on your linked phone. Review the request and match this code before approving.</p>
        <code>{desk.pending.exchange.id.slice(0,12)}</code>
        <p class="note">The request expires in five minutes.</p>
      </div>
    </Section>
    <div class="actions">
      <Button disabled={desk.busy} onclick={()=>navigate("start")}>Cancel</Button>
      <Button tone="horizon" disabled={desk.busy} onclick={yield* desk.handle(desk.poll(""))}>Check approval</Button>
    </div>
  {:else if step === "start" && !desk.saved && desk.platform.popup}
    <Section>
      <Row title="Set up Passwords" detail="Open the full window to link this browser or create a vault." icon="key" onclick={yield* desk.handle(desk.platform.popup.expand)} />
    </Section>
  {:else if step === "start" && !desk.saved}
    <Section>
      {#if !existing}
        <Row title="Create a vault" detail="Save logins, secure notes and project secrets." icon="key" onclick={() => navigate("create")} />
      {/if}
      <Row title="Link this device" detail="Approve from a device that already has Passwords." icon="device-laptop" onclick={() => navigate("pair")} />
      <Row title="Use a recovery key" detail="Recover your synced vaults." icon="shield-lock" onclick={() => navigate("recover")} />
      <Row title="Restore a backup" detail="Open an encrypted Passwords file." icon="archive" onclick={() => navigate("backup")} />
    </Section>
    {#if desk.platform.account && !desk.account}
      {#if desk.deferred}
        <p class="note">Sign in and set up sync to review the request in this tab.</p>
        <div class="controls"><Button disabled={desk.busy} onclick={yield* desk.handle(desk.sign_in)}>Sign in to Artisan Street</Button></div>
      {:else}
        <div class="controls"><a href="/auth?return_to=%2Fpasswords">Sign in to Artisan Street</a></div>
      {/if}
    {:else if desk.account}
      <p class="note">Signed in as {desk.account.email}</p>
    {/if}
    {#if !desk.deferred}<Install {desk} welcome />{/if}
  {:else if request}
    <Section title="Approve this device">
      <div class="form">
        <p class="note">Scan this link with your phone or open it on a device where Passwords is unlocked. The request expires in five minutes.</p>
        <Qr cells={encode(request, {border: 0}).data} />
        <code>{request}</code>
        <p class="note">Check that the approving device shows this code.</p>
        <code>{desk.pending?.exchange.id.slice(0,12)}</code>
        <div class="controls">
          <Button onclick={yield* desk.copy(request, "Link copied")}>Copy link</Button>
          <Button onclick={yield* desk.handle(desk.platform.link(request))}>Open link</Button>
        </div>
      </div>
    </Section>
    <div class="actions">
      <Button tone="quiet" onclick={() => navigate("start")}>Cancel</Button>
      <Button tone="horizon" onclick={yield* desk.handle(desk.poll(password))} disabled={desk.busy}>Check approval</Button>
    </div>
  {:else if kit}
    {@const key = Crypto.recovery_code(kit.user)}
    <Section title="Save your recovery key">
      <div class="form">
        <p>Keep this key somewhere private, away from this device. Artisan can’t recover it for you.</p>
        <code>{key}</code>
        <div class="controls">
          <Button icon="download" onclick={yield* desk.handle(save_key(key))}>Download</Button>
          <Button icon="copy" onclick={yield* desk.copy(key)}>Copy</Button>
        </div>
        {#if !sync}<p class="note">Until you turn on sync, also keep an encrypted backup. The recovery key alone can’t replace lost data.</p>{/if}
        <label class="check"><input type="checkbox" bind:checked={saved} />I’ve saved the recovery key</label>
      </div>
    </Section>
    <div class="actions">
      <Button tone="quiet" disabled={desk.busy} onclick={() => navigate("start")}>Cancel</Button>
      <Button tone="horizon" disabled={desk.busy || !saved} onclick={yield* submit()}>Open Passwords</Button>
    </div>
  {:else}
    <Section title={step === "start" ? "Unlock Passwords" : step === "create" ? "Create a vault" : step === "backup" ? "Restore a backup" : step === "recover" ? "Recover your vaults" : "Link this device"}>
      <div class="form">
        {#if step === "backup"}
          <Field label="Encrypted backup"><input type="file" accept=".json,.artisan" bind:files={file} /></Field>
          <p class="note">Enter the backup passphrase or your recovery key.</p>
        {/if}
        {#if step === "recover" || step === "backup"}
          {#if step === "recover" && !desk.saved && !desk.account && desk.platform.account}
            <Button disabled={desk.busy} onclick={yield* desk.handle(desk.sign_in)}>Sign in to recover synced vaults</Button>
          {/if}
          {#if step==="recover" && !desk.saved && !desk.platform.account}
            <p class="note">After entering your key, turn on sync in Settings to download your vaults.</p>
          {/if}
          <Field label="Recovery key"><input type="password" autocomplete="off" placeholder="AST1-…" bind:value={code} /></Field>
        {/if}
        {#if step !== "start" && (step !== "backup" || code)}
          <Passphrase {desk} label={step === "recover" || step === "backup" ? "New passphrase" : "Passphrase"} bind:password bind:confirm />
        {:else}
          <Field label="Passphrase"><input type="password" autocomplete="current-password" bind:value={password} maxlength="2048" /></Field>
        {/if}
        {#if step === "create" && desk.account && !existing}
          <label class="check"><input type="checkbox" bind:checked={sync} />Sync with {desk.account.email}</label>
        {/if}
        {#if step === "start" && desk.device_key}
          <Button disabled={desk.busy} onclick={yield* desk.handle(desk.by_phone)}>Unlock with phone</Button>
        {/if}
        {#if step === "start" && desk.enrolled}
          <Button onclick={yield* desk.handle(desk.unlock("", true))} disabled={desk.busy}>Unlock with biometrics</Button>
        {/if}
      </div>
    </Section>
    <div class="actions">
      {#if step === "start"}
        <Button tone="quiet" onclick={() => navigate("recover")}>Use recovery key</Button>
      {:else}
        <Button tone="quiet" disabled={desk.busy} onclick={() => navigate("start")}>Back</Button>
      {/if}
      <Button data-submit tone="horizon" disabled={desk.busy} onclick={yield* submit()}>
        {desk.busy ? "Working…" : step === "start" ? "Unlock" : step === "backup" ? "Restore" : step === "recover" ? "Recover" : "Continue"}
      </Button>
    </div>
  {/if}
  {#if desk.ready && desk.error}<p class="error note">{desk.error}</p>{/if}
  {#if desk.message}<p class="note">{desk.message}</p>{/if}
</main>

<style>
  .gate { display: flex; flex-direction: column; gap: 16px; width: min(560px, 100% - 32px); padding: 20px; margin-block: 16px; border-radius: 20px; background: var(--bg); box-shadow: var(--overlay); position: relative; overflow-wrap: anywhere; }
  .brand { display: flex; align-items: center; justify-content: space-between; padding: 4px; }
  .brand .controls { gap: 12px; }
  .wordmark { width: 22px; height: 36px; display: inline-flex; flex: none; }
  .wordmark :global(svg) { width: 100%; height: 100%; display: block; }
  @media (max-width: 420px) {
    .gate { padding: 14px; width: calc(100% - 16px); }
    .brand h1 { font-size: 20px; }
  }
</style>
