<script lang="ts">
  import { untrack } from "svelte"
  import type { Desk } from "../desk.svelte.ts"

  let { desk }: { desk: Desk } = $props()
  let status = $state("")
  let alert = $state("")
  let polite_ready = false
  let assertive_ready = false

  $effect(() => {
    const { id, text } = desk.polite
    const ready = polite_ready
    polite_ready = true
    if (id === 0 || !text) {
      status = ""
      return
    }
    if (!ready || untrack(() => status) === text) {
      status = ""
      let frame1 = 0
      let frame2 = 0
      frame1 = requestAnimationFrame(() => {
        frame2 = requestAnimationFrame(() => {
          status = text
        })
      })
      return () => {
        cancelAnimationFrame(frame1)
        cancelAnimationFrame(frame2)
      }
    }
    status = text
  })

  $effect(() => {
    const { id, text } = desk.assertive
    const ready = assertive_ready
    assertive_ready = true
    if (id === 0 || !text) {
      alert = ""
      return
    }
    if (!ready || untrack(() => alert) === text) {
      alert = ""
      let frame1 = 0
      let frame2 = 0
      frame1 = requestAnimationFrame(() => {
        frame2 = requestAnimationFrame(() => {
          alert = text
        })
      })
      return () => {
        cancelAnimationFrame(frame1)
        cancelAnimationFrame(frame2)
      }
    }
    alert = text
  })
</script>

<div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{status}</div>
<div class="visually-hidden" role="alert" aria-live="assertive" aria-atomic="true">{alert}</div>
