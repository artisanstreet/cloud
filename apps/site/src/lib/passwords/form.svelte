<script lang="ts" effect>
  import { untrack } from "svelte"
  import { Effect, Schema } from "effect"
  import { Change, generate, passphrase, strong, origin, type Entry, type Separator } from "@artisanstreet/passwords"
  import type { Desk } from "./desk.svelte.ts"
  import { draft, contacts, contact_names, to_fields } from "./draft.ts"
  import { Page, type Kind, kinds, filter } from "./navigation.ts"
  import { read_file } from "./storage.ts"
  import Button from "./ui/button.svelte"
  import Section from "./ui/section.svelte"
  import Field from "./ui/field.svelte"
  import Row from "./ui/row.svelte"
  import Policy from "./policy.svelte"

  let { desk, kind, entry }: { desk: Desk; kind: Kind; entry?: Entry | undefined } = $props()
  let form = $state(untrack(() => draft(kind, entry?.fields, desk.website)))
  let visible = $state(false)
  let settings = $state(false)
  let recipe = $state({ ...strong })
  let mode = $state<"characters" | "words">("characters")
  let words = $state(6)
  let separator = $state<Separator>(" ")
  const back = () => entry ? Page.Item({id:entry.id,via:desk.page._tag === "Form" ? desk.page.via : undefined}) : Page.List()
  const create_password = Effect.gen(function* () {
    form.password = yield* (mode === "words" ? passphrase(words, separator) : generate(recipe))
    visible = true
  })
  const attach = (event: Event) => desk.handle(Effect.gen(function* () {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) return
    const file = input.files?.[0]
    if (!file) return
    const bytes = yield* read_file(file, 6000000)
    form.attachments.push({ name: file.name, data: Schema.encodeSync(Schema.Uint8ArrayFromBase64)(bytes) })
    input.value = ""
  }))
  const register=$derived(!entry && form.kind==="Login" && desk.site_fields?.signup && desk.website && origin(form.website)===desk.website)
  const save = (fill:boolean) => desk.handle(Effect.gen(function* () {
    const fields = yield* to_fields($state.snapshot(form), entry?.fields)
    const change = entry ? Change.Edit({id:entry.id,fields}) : Change.Add({fields:[fields]})
    const source=desk.page
    yield* desk.update(change)
    if(desk.page!==source || !desk.current)return
    if(fill && desk.platform.popup && desk.website && fields.content._tag==="Login"){
      yield* desk.platform.popup.details(desk.website,fields.content).pipe(Effect.catch(failure=>Effect.sync(()=>{
        desk.error="Login saved. "+failure.message
      })))
    }
    if(desk.page===source)desk.page=back()
    if (!entry) {
      desk.query = ""
      if (desk.category === "Favorites" || (filter[desk.category] && filter[desk.category] !== form.kind)) desk.category = "All items"
    }
    if(!desk.error)desk.notify(fill ? "Login saved and filled" : entry ? "Changes saved" : "Item saved")
  }))
</script>

{#snippet actions()}
    <Button disabled={desk.busy} onclick={() => desk.go(back())}>Cancel</Button>
    <Button tone={register?"secondary":"horizon"} disabled={desk.busy} onclick={yield* save(false)}>Save</Button>
    {#if register}
      <Button tone="horizon" disabled={desk.busy || !form.password} onclick={yield* save(true)}>Save and fill</Button>
    {/if}
{/snippet}
<Section title={entry ? entry.fields.title : "New item"} {actions}>
  <div class="form">
    {#if !entry}
      <Field label="Item type">
        <select bind:value={form.kind}>
          {#each Object.entries(kinds) as [key, label] (key)}
            {#if key !== "Passkey"}<option value={key}>{label}</option>{/if}
          {/each}
        </select>
      </Field>
    {/if}
    <Field label="Title"><input bind:value={form.title} maxlength="256" autocomplete="off" placeholder={form.kind === "Secret" ? "Defaults to the variable name" : "Item name"} /></Field>
    {#if form.kind === "Login"}
      <Field label="Website"><input readonly={!!form.authenticator} bind:value={form.website} inputmode="url" placeholder="https://example.com" autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
      <Field label="Username"><input readonly={!!form.authenticator} bind:value={form.username} autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
      <Field label="Password"><input type={visible ? "text" : "password"} bind:value={form.password} autocomplete="new-password" spellcheck="false" /></Field>
      <div class="controls">
        <Button icon="eye" aria-pressed={visible} onclick={() => visible = !visible}>{visible ? "Hide" : "Show"}</Button>
        <Button icon="refresh" onclick={yield* desk.handle(create_password)}>Generate</Button>
        <Button icon="settings" aria-label="Generator options" tone="quiet" aria-expanded={settings} onclick={() => settings = !settings} />
      </div>
      {#if settings}
        <Field label="Generator">
          <select bind:value={mode}>
            <option value="characters">Random characters</option>
            <option value="words">Random words</option>
          </select>
        </Field>
        {#if mode === "words"}
          <div class="controls">
            <Field label="Words"><input type="number" min="6" max="12" bind:value={words} /></Field>
            <Field label="Separator">
              <select bind:value={separator}>
                <option value=" ">Space</option>
                <option value=".">Period</option>
                <option value="_">Underscore</option>
              </select>
            </Field>
          </div>
        {:else}
          <Field label="Length"><input type="number" min="8" max="128" bind:value={recipe.length} /></Field>
          <div class="controls">
            <label class="check"><input type="checkbox" bind:checked={recipe.uppercase} />Uppercase</label>
            <label class="check"><input type="checkbox" bind:checked={recipe.numbers} />Numbers</label>
            <label class="check"><input type="checkbox" bind:checked={recipe.symbols} />Symbols</label>
          </div>
        {/if}
      {/if}
      {#if form.authenticator}
        <Row title="Verification codes" detail="Remove phone verification from the item before changing its website or username." />
      {:else}
        <Field label="Verification code setup key"><input type="password" bind:value={form.otp} autocomplete="off" placeholder="Base32 key or otpauth link" /></Field>
      {/if}
    {:else if form.kind === "Card"}
      <Field label="Cardholder"><input bind:value={form.holder} autocomplete="off" /></Field>
      <Field label="Card number"><input bind:value={form.number} autocomplete="off" inputmode="numeric" /></Field>
      <div class="controls">
        <Field label="Expiration"><input bind:value={form.expiry} autocomplete="off" placeholder="MM/YY" /></Field>
        <Field label="Security code"><input bind:value={form.code} type="password" inputmode="numeric" autocomplete="off" /></Field>
      </div>
    {:else if form.kind === "Identity"}
      {#each contacts as key (key)}
        <Field label={contact_names[key]}><input bind:value={form.identity[key]} autocomplete="off" /></Field>
      {/each}
    {:else if form.kind === "Secret"}
      <div class="controls">
        <Field label="Project"><input bind:value={form.project} autocomplete="off" maxlength="128" /></Field>
        <Field label="Environment"><input bind:value={form.environment} autocomplete="off" maxlength="128" /></Field>
      </div>
      <Field label="Variable name"><input bind:value={form.variable} autocomplete="off" placeholder="DATABASE_URL" spellcheck="false" maxlength="256" /></Field>
      <Field label="Type"><select bind:value={form.format}><option value="string">String</option><option value="json">JSON</option></select></Field>
      <Field label="Value">
        {#if visible}
          <textarea bind:value={form.value} autocomplete="off" spellcheck="false"></textarea>
        {:else}
          <input type="password" value={form.value} oninput={event => form.value = event.currentTarget.value} autocomplete="off" />
        {/if}
      </Field>
      <div class="controls"><Button icon="eye" aria-pressed={visible} onclick={() => visible = !visible}>{visible ? "Hide" : "Show or edit multiple lines"}</Button></div>
    {/if}
    <Field label="Notes"><textarea bind:value={form.notes} rows={form.kind === "Note" ? 8 : 3} autocomplete="off" spellcheck="false"></textarea></Field>
    <Field label="Tags"><input bind:value={form.tags} placeholder="Separate tags with commas" autocomplete="off" /></Field>
  </div>
</Section>
<Section title="Attachments">
  {#each form.attachments as attachment, index (attachment)}
    <Row title={attachment.name}>
      {#snippet action()}<Button icon="trash" aria-label={"Remove " + attachment.name} onclick={() => form.attachments.splice(index,1)} />{/snippet}
    </Row>
  {/each}
  <div class="form"><Field label="Add a file up to 6 MB"><input type="file" onchange={yield* attach(event)} /></Field></div>
</Section>
<Section title="Agent access">
  <div class="form">
    <label class="check"><input type="checkbox" checked={form.policy !== null} onchange={event => form.policy = event.currentTarget.checked ? { ...desk.vault!.packet.access.policy } : null} />Restrict access for this item</label>
    {#if form.policy}
      <Policy bind:credentials={form.policy.credentials} bind:factors={form.policy.factors} ceiling={desk.vault!.packet.access.policy} />
    {/if}
  </div>
</Section>
<div class="actions">
  {@render actions()}
</div>
