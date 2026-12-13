<script lang="ts" effect>
  import { Data, Effect } from "effect"
  import { invalid } from "@artisanstreet/passwords"
  import { authorization_path, link, type Account, type Link } from "@artisanstreet/passwords/api"
  import type { Session } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import Button from "./ui/button.svelte"
  import Row from "./ui/row.svelte"

  let { desk, session }: { desk: Desk; session: Session } = $props()
  type Stage = Data.TaggedEnum<{
    Local: {}
    Waiting: { link:Link; url:string }
    Approved: { link:Link; account:Account }
  }>
  const Stage = Data.taggedEnum<Stage>()
  let stage = $state.raw<Stage>(Stage.Local())
  const cancel = () => {
    stage = Stage.Local()
    desk.error = ""
  }
  const begin = Effect.gen(function* () {
    if (desk.platform.popup) return yield* desk.platform.popup.sync
    const pending = yield* link(session.user,desk.platform.label)
    const url = desk.platform.site + authorization_path(pending.request)
    stage = Stage.Waiting({ link:pending,url })
    yield* desk.platform.link(url)
  })
  const review = Effect.gen(function* () {
    const current = stage
    if (!Stage.$is("Waiting")(current)) return
    if (current.link.expires<=Date.now()) {
      cancel()
      return yield* invalid("This link expired. Start a new sign-in.")
    }
    const {account} = yield* desk.platform.api.approved(current.link)
    if (!account || current!==stage) return
    stage = Stage.Approved({link:current.link,account})
  })
  const accept = Effect.gen(function* () {
    const current = stage
    if (!Stage.$is("Approved")(current)) return
    yield* desk.attach(session,desk.platform.api.connect(session.user,current.account,current.link))
    yield* desk.check_phone
  })
  yield* Effect.forever(Effect.gen(function* () {
    yield* Effect.sleep(2000)
    if (Stage.$is("Waiting")(stage) && !desk.busy && !desk.error && !document.hidden)
      yield* desk.handle(review)
  }))
</script>

{#if stage._tag==="Local"}
  <Row title="Only on this device" detail="Sign in to sync encrypted vaults with your Artisan account.">
    {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(begin)}>{desk.platform.popup ? "Open settings" : "Sign in"}</Button>{/snippet}
  </Row>
{:else if stage._tag==="Waiting"}
  {@const url = stage.url}
  <div class="form">
    <p class="note">Approve sync in your browser. Check that the code matches before continuing.</p>
    <code>{stage.link.request.id.slice(0,12)}</code>
    <div class="controls">
      <Button disabled={desk.busy} onclick={yield* desk.handle(desk.platform.link(url))}>Open link</Button>
      <Button disabled={desk.busy} onclick={yield* desk.copy(url,"Link copied")}>Copy link</Button>
    </div>
    <div class="actions">
      <Button tone="quiet" onclick={cancel}>Cancel</Button>
      <Button tone="horizon" disabled={desk.busy} onclick={yield* desk.handle(review)}>Check approval</Button>
    </div>
  </div>
{:else}
  {@const mismatch = stage.account.profile_id && stage.account.profile_id !== session.user.profile.id}
  <Row title={stage.account.email} detail={mismatch ? "This account already has different vaults. Link an existing device or use its recovery key." : "Confirm this is your account before syncing encrypted vaults."} />
  <div class="form">
    <div class="actions">
      <Button tone="quiet" disabled={desk.busy} onclick={cancel}>Cancel</Button>
      {#if !mismatch}<Button tone="horizon" disabled={desk.busy} onclick={yield* desk.handle(accept)}>Turn on sync</Button>{/if}
    </div>
  </div>
{/if}
