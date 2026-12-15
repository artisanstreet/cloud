<script lang="ts">
  const organization = "https://github.com/artisanstreet";
  const products = [
    { name: "SER", href: `${organization}/svelte-effect-runtime` },
    { name: "Aqua", href: `${organization}/aqua` },
    { name: "Artisan Editor", href: `${organization}/editor` },
    { name: "Artisan Passwords", href: "/passwords" },
  ];
</script>

<nav aria-label="Products">
  <ul>
    {#each products as { name, href } (name)}
      <li><a class="product" {href}>{name}</a></li>
    {/each}
  </ul>
</nav>

<style>
  nav {margin-top: clamp(28px, 6svh, 56px);}

  ul {
    display: grid;
    justify-items: start;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .product {
    display: block;
    padding-block: 0.3125rem;
    color: var(--ink);
    font-size: 1.125rem;
    font-weight: 500;
    line-height: 1.4;
    letter-spacing: -0.02em;
    text-decoration: none;
  }

  .product:hover {color: var(--link);}
  .product:focus-visible {outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px;}

  @media (max-width: 850px) and (min-height: 501px), (max-width: 600px) {
    nav {margin-top: 1rem;}
    ul {display: flex; flex-wrap: wrap; column-gap: 1.125rem;}
    .product {font-size: 0.9375rem;}
  }

  @media (max-height: 500px) {
    nav {margin-top: 8px;}
    ul {display: flex; flex-wrap: wrap; column-gap: 0.875rem;}
    .product {padding-block: 2px; font-size: 0.875rem;}
  }
</style>
