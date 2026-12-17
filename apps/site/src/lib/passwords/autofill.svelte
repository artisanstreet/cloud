<script lang="ts" effect>
  import { Effect } from "effect"
  import { description, totp, invalid } from "@artisanstreet/passwords"
  import type { Session } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import type { Device, Application } from "./platform.ts"
  import { retrieve } from "./code.ts"
  import Prompt from "./ui/prompt.svelte"
  import Field from "./ui/field.svelte"
  import Section from "./ui/section.svelte"
  import Button from "./ui/button.svelte"
  import Row from "./ui/row.svelte"

  let {desk,session,device,application}: {desk:Desk;session:Session;device:Device;application:Application} = $props()
  const factor = $derived(application.action==="factor")
  const associations = $derived(session.preferences.applications ?? [])
  const associated = $derived(associations.find(item=>item.package===application.package))
  const changed = $derived(associated && associated.certificate!==application.certificate)
  const certificate_warning = "The app’s signing certificate changed. Review the app and remove its previous association in Passwords settings before continuing."
  $effect(() => {
    if (changed) {
      void application.package
      desk.announce(certificate_warning, "assertive")
    }
  })
  let selected = $derived(associated && !changed ? associated.vault + "/" + associated.entry : "")
  let remember = $state(false)
  const choices = $derived(desk.vaults.flatMap(vault=>vault.vault.entries.flatMap(entry=>{
    const login = entry.fields.content
    if (entry.trashed!==null || login._tag!=="Login" || !(factor ? login.otp || login.authenticator?.owner===session.user.profile.id : login.username || login.password)) return []
    const id = vault.packet.access.vault
    return [{key:id+"/"+entry.id,vault:id,entry,login,label:entry.fields.title + " · " + description(login) + " · " + vault.vault.name}]
  })))
  const fill = Effect.gen(function* () {
    const choice = choices.find(value=>value.key===selected)
    if (!choice || changed) return yield* invalid("Choose a login first.")
    const code = factor && choice.login.authenticator ? (yield* retrieve(desk,choice.vault,choice.entry)).code : factor && choice.login.otp ? totp(choice.login.otp,Date.now())?.code : null
    if (factor && !code) return yield* invalid("This login doesn’t have a verification code.")
    if (remember) {
      const next = {package:application.package,certificate:application.certificate,vault:choice.vault,entry:choice.entry.id}
      const applications = [...associations.filter(item=>item.package!==application.package),next]
      yield* desk.persist({...session,preferences:{...session.preferences,applications}})
    }
    yield* device.fill(choice.login,code??null)
  })
</script>

<Prompt title={factor ? "Fill verification code" : "Fill login"}>
  <Section>
    <Row title={application.name} detail={application.package} icon="device-laptop" />
    <div class="form">
      {#if changed}
        <p class="error note">{certificate_warning}</p>
      {:else if choices.length}
        <Field label="Account">
          <select bind:value={selected}>
            <option value="">Choose a login</option>
            {#each choices as item (item.key)}
              <option value={item.key}>{item.label}</option>
            {/each}
          </select>
        </Field>
        {#if !associated || selected!==associated.vault + "/" + associated.entry}
          <p class="note">Check the app name and package before sharing these details.</p>
          <label class="check"><input type="checkbox" bind:checked={remember} />Remember this account for this app</label>
        {/if}
      {:else}
        <p class="note">Save a matching login in Passwords first.</p>
      {/if}
      {#if desk.error}<p class="error note">{desk.error}</p>{/if}
      <div class="actions">
        <Button onclick={yield* desk.handle(device.cancel)}>Cancel</Button>
        <Button tone="horizon" disabled={!selected || changed || desk.busy} onclick={yield* desk.handle(fill)}>Fill</Button>
      </div>
    </div>
  </Section>
</Prompt>
