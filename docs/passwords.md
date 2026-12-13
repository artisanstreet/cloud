# Artisan Passwords cryptographic design

This document describes the engineering preview of `artisan-passwords-v1`. It covers the encrypted vault, synchronization protocol, developer grants and browser fills. Independent cryptographic review and a public assessment are still outstanding. Use synthetic data while evaluating this version.

## Trust boundaries

A compromise of the storage service alone should expose encrypted records and metadata. Someone who gains control of an Artisan account can reach account services. Opening a vault also requires a local unlock secret, recovery key or approval from a device that already holds the identity.

The client, its update channel, the operating system and every device with the unlocked identity are trusted. A service that can replace the web client can deliver malicious code. A browser extension distributed independently has its own update channel. None of the designs protect a session on a compromised endpoint. A member can keep everything they could already read. Removing them protects future revisions after the change reaches other devices.

| Participant | Information available |
| --- | --- |
| Core | Account and public keys, device IDs and labels, sign-in method, network and timing data, vault IDs, membership and roles, access policy, revision, approximate size, encrypted packets, grant IDs and expiry, usage counters, exchange intent and state |
| Vault members | All items and history in shared vaults including attachments, Trash, any saved verification seeds, activity and approval details |
| Requesting project | Names, types and values selected by the grant, including later value changes while authorized |
| Agent using browser tools | Request references, status and a short-lived continuation after success. A controller of the target page may also inspect fields or use the resulting session. |

Exchange intent can include a website origin, project and environment names, requested variable names, a device label and requester-supplied agent and thread labels. Treat labels as unverified. The approval URL for a project contains a private decryption key in its fragment. Keep it out of logs, tickets and agent transcripts. A browser can retain the URL in local history. When account sign-in intervenes, the site records the pending request in session storage with a five-minute expiry and consumes it on return.

## Keys and encodings

The [OpenAI and Anthropic joint statement](https://www.anthropic.com/news/joint-statement-cryptography) recommends accelerating migration to post-quantum cryptography. The vault uses [ML-KEM-1024](https://csrc.nist.gov/pubs/fips/203/final) for key establishment and [ML-DSA-87](https://csrc.nist.gov/pubs/fips/204/final) for signatures. [NIST SP 800-227](https://csrc.nist.gov/pubs/sp/800/227/final) describes KEM usage. Third-party passkeys use the site's supported WebAuthn algorithm, currently ES256 here. Transport security, account providers and hardware protection have separate security properties.

Byte strings use unpadded base64url unless noted. Text is UTF-8. Ordered arrays use compact ECMAScript JSON serialization. The protocol's [canonical inputs](../packages/passwords/src/protocol.ts) define the field order. A digest is SHA-256. Key derivations use [HKDF-SHA-512](https://www.rfc-editor.org/rfc/rfc5869.html) with the suite name as salt and a purpose string as info. Each signature uses the UTF-8 context `artisan-passwords-v1/<purpose>`.

1. The client generates a 32-byte identity seed with the platform cryptographic random number generator. Separate `identity/kem` and `identity/signature` derivations produce 64 and 32 bytes for deterministic key generation. The profile ID hashes the suite and both encoded public keys joined with ASCII colon characters.
2. A local passphrase protects the seed using Argon2id with a new 16-byte salt, 64 MiB of memory, three passes, four lanes and a 32-byte result. These parameters follow the memory-constrained profile in [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html#section-4). A copied local database or encrypted backup permits offline guesses. Choose a long, unique passphrase.
3. [AES-256-GCM](https://csrc.nist.gov/pubs/sp/800/38/d/final) encrypts the seed with additional data `artisan-passwords-v1/unlock/<profile ID>`. All GCM records encode the fresh random 12-byte nonce, ciphertext and 16-byte authentication tag in that order. A passphrase change reseals the local seed. Old backups keep their original unlock secret.
4. The recovery key is the seed plus the first three bytes of its SHA-256 digest in unpadded base32, with an `AST1-` prefix. The checksum catches typing errors. Possession is equivalent to possession of the identity. The key cannot reconstruct lost ciphertext.

## Vault records

Every revision gets an independent random 32-byte content key. The owner signs the access record, including vault ID, epoch, policy, approved grant descriptors and ordered member IDs and roles. The revision writer signs the certificate, access record, revision, writer ID, per-member key envelopes, ciphertext digest and project releases. Clients check identities, roles and both signatures. Only owners change membership, policy and project grants. Accept a shared vault only after comparing the owner's profile ID through a trusted channel.

Each member receives a separate ML-KEM encapsulation. The 32-byte wrapping key derives from the shared secret. HKDF info is `wrap/` followed by the encoded SHA-512 digest of the JSON array containing `"wrap"`, purpose, recipient key and encapsulation. The digest keeps the input within [Node's HKDF limit](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptohkdfsyncdigest-ikm-salt-info-keylen). The reader also accepts the full array as HKDF info for early preview records. Decryption always verifies the GCM tag.

The vault purpose is `vault/<digest of access description>/<revision>`. A member envelope adds `/<member ID>`. The GCM additional data prefixes the purpose with the suite and a slash. An editor can sign a new version with an existing owner certificate. A malicious editor can alter entries, disrupt availability or publish misleading values. Treat an editor of a project vault like a maintainer who can change server configuration.

Writes compare the previous signature digest in a database transaction. A device with a known revision rejects a rollback or same-version fork. A deletion requires an owner signature over owner ID, vault ID, revision and signature digest. The owner’s other devices check this proof before discarding an unchanged copy. Conflicting offline edits require review and can be kept as a separate private vault. Revoked members lose access to shared records during sync. A new device has no independent global checkpoint. A malicious storage provider can withhold changes or show separate histories.

## Devices and sign-in

Enrollment combines an authenticated Artisan account with an identity signature over account, device, label and the digest of a random device credential. Core stores the digest. This bearer credential is scoped to Passwords. A browser tab can authorize a pending enrollment for a native client without transferring the browser's account cookie.

Pairing creates an ephemeral ML-KEM key and a random polling credential. The exchange ID hashes the suite, protocol label, recipient, credential digest and serialized intent. The approving device checks the reference, displays the purpose and wraps the identity recovery material to the recipient. Compare the request on both devices before approving. A pairing invitation grants access to the full identity. The requesting device verifies that the enrolled profile matches the recovered key.

A linked browser can also request a phone unlock. It keeps a device-specific HKDF output outside its locked vault. An HMAC-SHA-256 over the device, owner, ephemeral recipient key, credential digest and timestamp authenticates the request. The approving phone checks enrollment, freshness and user presence. A stolen copy of that local proof key can request an approval. It cannot decrypt the vault on its own.

The Android client uses Android Keystore and biometric authentication for local unlock. Artisan account sign-in approval has its own key and an independent, single-use recovery code. Its signed challenge includes the action, account, device, requester, reported country, expiry and factor information. An account recovery code disables that sign-in factor and revokes the corresponding sync device. It cannot recover vault contents. Current devices share an exportable vault identity. Revoking sync stops future server access through that device credential. A copied identity still decrypts ciphertext addressed to that identity.

The approval phone keeps a bounded, encrypted review history on the device. It considers the last 30 days and at most 32 decisions. After five approvals it warns about unfamiliar browsers, countries or times. A new country combined with an unfamiliar browser or time, or another request similar to one declined within ten minutes, delays the button for 20 seconds. A previously handled challenge cannot be approved again. Clear the history in Settings. No approval history is included in a portable backup. These are product heuristics. Browser labels are coarse and virtual private networks can change the apparent country. The signals never replace biometric approval. [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html) discusses fraud indicators and their privacy implications.

A local snapshot binds encrypted preferences to the lock, a random version and signed revision references. Portable backups omit the sync credential and Android app associations. Browser unlock state in the extension lives in Chrome session storage until manual lock, expiry or browser shutdown. JavaScript can clear some byte buffers, but immutable strings, browser memory, swap and garbage collection preclude a reliable memory-erasure guarantee.

## Verification codes

A login can hold a synchronized [TOTP](https://www.rfc-editor.org/rfc/rfc6238.html) seed or a reference to a separate Android authenticator. For phone-only enrollment, use a fresh seed from the account provider. The app rejects a seed it recognizes in that login’s history. It cannot detect copies in other vaults, backups or external apps. The seed passes through the phone’s bundled client during setup. The native host imports it under [Android Keystore key protection](https://developer.android.com/reference/android/security/keystore/KeyProtection) with a biometric authorization for each HMAC operation. The bridge returns one code and its expiry. Changing biometric enrollment can invalidate this key. Keep the website’s own recovery codes.

The reference includes a random ID, owner identity, period and digits. The local key alias also depends on the vault, entry, username and exact site origin. A remote request encrypts the target and optional sign-in grant to the vault identity. Its ML-DSA signature covers the encrypted target, mailbox, linked device, issue time, polling credential digest and fresh response key. The phone verifies the request and linked device, checks the login and active grant, and displays the site and requester. A [biometric operation](https://developer.android.com/reference/androidx/biometric/BiometricPrompt.CryptoObject) authorizes one code. With little time left in the TOTP period, the phone waits for a fresh value. The phone rechecks access, signs the code and expiry with the exchange ID, and encrypts the reply to the ephemeral key. The browser checks the signature and expiry before use. TOTP codes themselves can still be copied and used until they expire. Anyone controlling the signed-in tab can observe a filled code.

Deleting a phone-only link on that device removes the key. Elsewhere this detaches the reference. Removing all local data clears all of this app’s phone-only keys. Restore and recovery of the vault alone cannot regenerate them. Phone-only approvals require Passwords to be open on the linked phone.

## Projects and agents

Project initialization encrypts the proposed values before uploading them. The uploader generates a separate ML-KEM recipient for the response. The owner checks proposed names, existing values take precedence, and the client creates a one-run response or expiring grant. The latter pins the owner, vault, selected entry IDs and variable names, project, environment, recipient and expiry. Each new eligible revision signs and encrypts a delivery to that recipient. A trashed, renamed, missing or newly restricted entry stops delivery of the group. Clients check the signature, certificate, scope, expiry and revision against the grant.

The SDK manifest and generated declarations contain structure and names. Store grants like secrets. As with any process environment, a person or agent able to edit or execute code in a receiving process has effective access. A child process can copy or retain a value. Removing the grant prevents future delivery from an honest server. Rotate exposed credentials at their issuer.

A browser login link can include a public request reference in its fragment. The website can see this reference. It contains no password, grant, continuation or factor material. A user must open the toolbar on that site and approve a specific saved login. An unlocked one-time fill asks for a click. Repeated access and code approvals require separate confirmation.

Browser approvals bind to a saved entry and exact origin in a user-selected tab. Verification codes have a separate policy and require a recent matching login. A continuation rotates after successful use and expires. Requests returning a receipt keep the value out of the tool result. The page still receives the form values. The extension does not make an untrusted page safe.

## Evidence and limitations

[The interoperability test](../packages/passwords/tests/crypto.test.ts) verifies the access and revision signatures, rejects an incorrect signing context and opens a generated vault through the Node 24 OpenSSL implementation. [Core integration tests](../apps/core/tests/products/passwords) exercise competing writes, signature checks, grants, pairing, phone approval, recovery, revocation and deletion against PostgreSQL-compatible storage.

The [pinned post-quantum implementation](https://github.com/paulmillr/noble-post-quantum/blob/0.8.0/README.md#security) reports no independent audit. Passing a cross-implementation test establishes interoperability for the tested records. Certification, side-channel resistance, end-to-end protocol correctness, hardware attestation and resistance to future cryptanalysis require separate evaluation. Before shipping, review the signed transcripts, key lifecycle, update channels, mobile hosts, origin isolation, backup recovery and metadata retention with independent reviewers.
