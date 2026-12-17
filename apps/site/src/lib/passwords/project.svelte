<script lang="ts" effect>
  import {environment_id,variable_name} from "@artisanstreet/passwords"
  import type { Local } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import { Page } from "./navigation.ts"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Field from "./ui/field.svelte"
  import Button from "./ui/button.svelte"
  import Value from "./ui/value.svelte"

  let {desk,local,toolkit}:{desk:Desk;local:Local;toolkit:string}=$props()
  const targets=$derived.by(()=>{
    const found=new Map<string,{project:string;environment:string;variable:string}>()
    for(const entry of local.vault.entries){
      const data=entry.fields.content
      if(entry.trashed!==null || data._tag!=="Secret")continue
      const {project,environment,variable}=data
      if(!environment_id(project) || !environment_id(environment) || !variable_name.test(variable))continue
      const name=project+" · "+environment
      if(!found.has(name))found.set(name,{project,environment,variable})
    }
    return found
  })
  let selection=$state("")
  const target=$derived(targets.get(selection))
  const suffix=$derived(target?' --project "'+target.project+'" --environment "'+target.environment+'"':"")
  const install=$derived("pnpm add "+toolkit)
  const setup=$derived("pnpm exec artisan-passwords init"+suffix)
  const run="pnpm exec artisan-passwords run -- pnpm dev"
  const prompt=$derived("Use Artisan Passwords in this project. Install the SDK with "+install+". Use the setup_passwords tool if available"+(target?' with project "'+target.project+'" and environment "'+target.environment+'"':"")+", or run "+setup+". Let me review the variables and package scripts in Passwords. If values are missing, let me enter them in Passwords. Keep the original .env and template files. Never request secrets in chat or print their values or private links. Use the generated types and verify setup with pnpm exec artisan-passwords status. Keep using connected package scripts as usual. For other commands, prefix the command with pnpm exec artisan-passwords run --.")
  let more=$state(false)
  const terminal_id = $props.id()
</script>

<Section title="Connect a project">
  {#if !desk.current?.preferences.connection}
    <Row icon="refresh" title="Set up sync" detail="Project approvals use your Artisan Street account." onclick={()=>desk.go(Page.Section({name:"Settings"}))} />
  {/if}
  {#if targets.size}
    <div class="form">
      <Field label="Project and environment">
        <select bind:value={selection}>
          <option value="">Use the project folder name · Development</option>
          {#each Array.from(targets.keys()) as key (key)}<option value={key}>{key}</option>{/each}
        </select>
      </Field>
    </div>
  {/if}
  <Row icon="bot-id" title="Set up with an agent" detail="Give your coding agent the setup prompt, then review the variables and grant in Passwords.">
    {#snippet action()}<Button icon="copy" onclick={yield* desk.copy(prompt,"Setup prompt copied")}>Copy prompt</Button>{/snippet}
  </Row>
  <Row icon="folder-code" title="Set up in a terminal" detail="Run these commands from the project folder with Node 24.11+ (24.x) or 26+ and pnpm." expanded={more} controls={terminal_id} onclick={()=>more=!more} />
  {#if more}
    <div id={terminal_id} class="disclosure">
      <Value {desk} label="Install the SDK" value={install} mono />
      <Value {desk} label="Import .env, use a template or link existing variables" value={setup} mono />
      <Value {desk} label="Start with a connected script" value="pnpm dev" mono />
      <Value {desk} label="Start without changing scripts" value={run} mono />
      <Value {desk} label="Read a variable in server code" value={'import { env } from "@artisanstreet/env"\n\nconst value = env("'+(target?.variable??"DATABASE_URL")+'")'} mono />
      <Value {desk} label="MCP server command" value="pnpm exec artisan-passwords mcp" mono />
      <div class="form">
        <p class="note">Setup keeps .env and adds it to .gitignore. Check any tracked copies. Without .env or a project manifest, setup can read the names from .env.example, .env.sample or .env.template. Enter missing values in Passwords. Keep the generated declarations and .artisan/passwords.json in version control.</p>
        <p class="note">If you connect scripts during setup, keep using your usual commands. Undo with <code>pnpm exec artisan-passwords restore-scripts</code>. Any process you start with these values can read them.</p>
        <a href={toolkit} download>Download the SDK</a>
      </div>
    </div>
  {/if}
</Section>

<style>
  .disclosure > :global(* + *) { box-shadow: inset 0 1px var(--rule-shade), inset 0 2px var(--rule-light); }
</style>
