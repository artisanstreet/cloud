<script lang="ts" effect>
  import { untrack } from "svelte"
  import { Effect } from "effect"
  import { Change, member_role, invalid } from "@artisanstreet/passwords"
  import { import_items, review_import, export_vault } from "@artisanstreet/passwords/import"
  import { backup } from "@artisanstreet/passwords/session"
  import { dotenv } from "@artisanstreet/passwords/project"
  import type { Desk } from "./desk.svelte.ts"
  import { read_file } from "./storage.ts"
  import Button from "./ui/button.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Field from "./ui/field.svelte"

  let { desk }: { desk: Desk } = $props()
  let project = $state("")
  let environment = $state("Development")
  let format = $state(untrack(() => desk.category === "Project secrets" ? "project" : "passwords"))
  let files = $state<FileList>()
  let preview = $state.raw<(ReturnType<typeof review_import> & { signature: string }) | null>(null)
  let replace = $state(false)
  const count = $derived(preview ? preview.added.length + (replace ? preview.rotations.length : 0) : 0)
  let exporting = $state(false)
  const local = $derived(desk.vault)
  const writer = $derived(local && member_role(local.packet.access, desk.current!.user.profile.id) !== "Viewer")
  const review = Effect.gen(function* () {
    const file = files?.[0]
    const target = local
    if (!file || !target) return yield* invalid("Choose an export first.")
    const source = format
    const name = project.trim()
    const stage = environment.trim()
    const bytes = yield* read_file(file, 32000000)
    const parsed = source === "passwords" ? yield* import_items(bytes, target.vault.entries.filter(e=>e.trashed===null).map(e => e.fields)) :
      { added: yield* dotenv(new TextDecoder().decode(bytes), name, stage), skipped:0, duplicates:0 }
    if (local?.packet.signature !== target.packet.signature || files?.[0] !== file || source !== format || name !== project.trim() || stage !== environment.trim())
      return yield* invalid("The import changed. Review the file again.")
    replace = false
    preview = { ...review_import(target.vault.entries, parsed), signature: target.packet.signature }
  })
  const submit = Effect.gen(function* () {
    if (!preview || !count) return
    if (local?.packet.signature !== preview.signature) return yield* invalid("The vault changed. Review the file again.")
    const total = count
    const page = desk.page
    yield* desk.update(Change.Import({ added: preview.added, rotations: replace ? preview.rotations : [] }))
    if (desk.page !== page) return
    desk.list(format === "passwords" ? "All items" : "Project secrets")
    desk.notify("Imported " + total + (total === 1 ? " item" : " items"))
  })
  const save_backup = Effect.gen(function* () {
    const session=desk.current
    if(!session)return
    const data=yield* backup(session)
    if(desk.current!==session)return
    const file=new Blob([JSON.stringify(data)],{type:"application/json"})
    if(file.size>128000000)return yield* invalid("This backup exceeds 128 MB. Export large vaults separately.")
    yield* desk.download("Passwords.artisan",file)
  })
  const save = (name: string, value: string) => desk.handle(desk.download(name, new Blob([value],{type:"application/json"})))
</script>

{#if writer && local}
  <Section title={"Import into " + local.vault.name}>
    <div class="form">
      {#if preview}
        <p>{preview.added.length} new · {preview.rotations.length} changed · {preview.duplicates} unchanged · {preview.skipped} unsupported or empty</p>
        {#if preview.added.length}<p class="note">{preview.added.slice(0,5).map(f => f.title).join(", ")}{preview.added.length > 5 ? "…" : ""}</p>{/if}
        {#if preview.rotations.length}
          <label class="check"><input type="checkbox" disabled={desk.busy} bind:checked={replace} />Replace changed values</label>
          <p class="note">{preview.rotations.map(({secret}) => secret.project + " / " + secret.environment + " / " + secret.variable).join(", ")}</p>
          <p class="note">Existing grants will use the new values. Item details, permissions and earlier values stay in Passwords.</p>
        {/if}
        <div class="actions">
          <Button disabled={desk.busy} onclick={() => preview = null}>Back</Button>
          <Button tone="horizon" disabled={desk.busy || !count} onclick={yield* desk.handle(submit)}>Import</Button>
        </div>
      {:else}
        <Field label="Source">
          <select bind:value={format}>
            <option value="passwords">Password manager</option>
            <option value="project">Project secrets (.env)</option>
          </select>
        </Field>
        {#if format === "project"}
          <div class="controls">
            <Field label="Project"><input bind:value={project} placeholder="Cloud" /></Field>
            <Field label="Environment"><input bind:value={environment} /></Field>
          </div>
          <p class="note">Check who has access to this vault before adding project secrets. Everyone in the vault can read them.</p>
        {:else}
          <p class="note">Choose an Apple Passwords, Chrome, Bitwarden or 1Password CSV, an unencrypted Bitwarden or Artisan JSON export, or a 1PUX file. Review other apps’ attachments and custom fields separately.</p>
        {/if}
        <Field label="File"><input type="file" bind:files /></Field>
        <div class="actions"><Button tone="horizon" disabled={desk.busy || !files?.length} onclick={yield* desk.handle(review)}>Review import</Button></div>
      {/if}
    </div>
  </Section>
{/if}
<Section title="Export">
  <Row title="Encrypted backup" detail="All vaults on this device, protected by your passphrase and recovery key.">
    {#snippet action()}
      <Button icon="download" disabled={desk.busy} onclick={yield* desk.handle(save_backup)}>Back up</Button>
    {/snippet}
  </Row>
  {#if local}
    <Row title={"Export " + local.vault.name} detail="An unencrypted JSON file with every item, version and attachment.">
      {#snippet action()}<Button onclick={() => exporting = !exporting}>{exporting ? "Cancel" : "Export"}</Button>{/snippet}
    </Row>
    {#if exporting}
      <div class="form">
        <p class="note">Anyone with the file can read all passwords, project secrets and verification keys in this vault. Delete the file when you finish.</p>
        <div class="actions"><Button tone="danger" onclick={yield* save("Passwords.json", export_vault(local.vault))}>Export unencrypted</Button></div>
      </div>
    {/if}
  {/if}
</Section>
