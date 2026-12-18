# Privacy Policy

Last updated: [date of publication]

[Artisan Street legal entity], [organisation number], [address], Norway
("Artisan Street", "we", "us") is the controller for the personal data
described here. Contact us at [privacy contact email].

## What we never collect

We do not collect your threads, prompts, code, project files or their paths,
engine replies, voice recordings or transcripts. The relay carries traffic
between your devices with end-to-end encryption. We cannot read that traffic.

## Engine sign-in

When you connect a computer to your Artisan account, Editor automatically
syncs supported engine sign-ins with your other connected computers. These
can include API keys, provider account identifiers and session tokens.
Editor encrypts them before upload. Artisan manages the encryption key, so
we can decrypt this data and a newly connected computer can restore it
when you install the engine.

Removing a synced engine account deletes its saved credentials at the next
sync. Disconnecting a computer prevents it from retrieving new copies.
It cannot revoke credentials already issued by the provider.

## Your account

| Data | Why | Legal basis |
|---|---|---|
| Email address, display name, username, phone number if you add it, avatar | To create and run your account and contact you about it | Contract |
| Linked sign-in methods (email, Google, GitHub) and their account identifiers | To let you sign in | Contract |
| Two-step verification secret (encrypted) and recovery codes (hashed) | To protect your account | Contract |
| Plan | To provide the features of your plan | Contract |

When you sign in with Google or GitHub, that provider tells us your account
identifier, email address, name and avatar, and learns that you signed in to
Artisan Street. Their own privacy policies apply to them.

## Sign-in sessions and security

For each signed-in session we store a device name, IP address, browser or
client identifier, country, when it was created and last used, and when it
expires. We keep counters of recent requests to limit abuse. We use this to
keep your account secure, show you your active sessions and stop attacks.
Legal basis: contract and our legitimate interest in securing the Services.

## Machines and the relay

For each machine you connect we store its label, its public key, an internal
machine identifier and when it was last seen. The relay passes encrypted
traffic between your machines and sees only connection metadata: which of your
machines are connected, when, and how much data passes. Legal basis: contract.

## Configuration sync

If you sync configuration, we store the MCP server and skill configuration you
choose to sync, including any skill files, and which version each of your
machines has applied. We use it only to deliver it to your machines. Legal
basis: contract.

## Server logs and abuse detection

Our servers record requests: time, endpoint, result, IP address, client
version and timing. We use them to run and debug the Services, detect abuse
and detect access by unofficial clients, which our Terms of Service do not
allow. Legal basis: our legitimate interest in operating and protecting the
Services. You may object; see "Your rights".

## Update checks

The Software checks for updates and sends its version, platform and release
channel. It does not send any identifier. Legal basis: our legitimate interest
in keeping the Software up to date and secure.

## Usage analytics (only if you turn it on)

Usage analytics is off until you turn it on, and you can turn it off at any
time in Settings. When it is on, the Software sends events about how it is
used:

- when you open or update the Editor and finish setting it up;
- which coding engine, model and effort the runs you start use, how each run
  ended, how long it took and how many tokens it used. Models that are not
  published by a major provider are recorded only as "other";
- which on/off settings you change, and whether you turned them on or off,
  never text you typed, names, paths, addresses or URLs.

Events carry a random identifier created on your device. It is not linked to
your account and is replaced if you turn both usage analytics and crash
reports off and on again. Events also carry the platform and version. The full
list of events and their fields is published at
[api.artisan.st/v1/openapi.json](https://api.artisan.st/v1/openapi.json).

Legal basis: your consent. Withdrawing it stops collection immediately; it
does not affect collection before you withdrew.

## Crash reports (only if you turn it on)

Crash reports are off until you turn them on. A crash report contains the
version, platform, the same random identifier, the place in the Software's
source code that crashed and the stack trace as program module names and
offsets. It never contains the error message, logs or memory dumps. We also
record that a previous run ended without closing normally. Legal basis: your
consent.

## Email

We send email only about your account: sign-in codes, security notices,
changes to these terms and, if paid plans apply to you, billing. Legal basis:
contract.

## Who processes data for us

We use these processors, under data processing agreements:

| Processor | Purpose | Location |
|---|---|---|
| Cloudflare | Hosting, relay, storage | [region] |
| [Database host] | Account database | [region] |
| Resend | Sending email | [region] |
| PostHog | Usage analytics and crash reports | EU (Frankfurt, Germany) |

Where data is transferred outside the EEA we rely on the EU–US Data Privacy
Framework or the European Commission's standard contractual clauses.

## How long we keep data

| Data | Kept |
|---|---|
| Account data | Until your account is deleted. Deletion completes 30 days after you request it, unless you cancel. |
| Sessions | Until they expire or you sign out, then [period] |
| Machines | Until you remove the machine or delete your account |
| Synced configuration | Until you replace or delete it, or delete your account |
| Server logs | [30] days |
| Usage analytics and crash reports | Raw events for 1 year; aggregated statistics that identify no one are kept indefinitely |
| Backups | Deleted data leaves backups within [period] |

## Your rights

You have the right to access, correct, delete and receive a copy of your
personal data, to restrict or object to processing based on our legitimate
interest, and to withdraw consent at any time. Most of this you can do
yourself in your account settings and in the Software; for the rest, email
[privacy contact email]. We answer within one month.

Usage analytics is not linked to your account, so we cannot find your events
from your account. To have them deleted, send us the analytics identifier
shown in the Software's Settings.

You can complain to the Norwegian Data Protection Authority (Datatilsynet),
or to the authority where you live.

## Children

The Services are not for children under 13, and we do not knowingly collect
their data.

## Changes

We will tell you about material changes by email or in the Software before
they take effect. The current version is always at artisan.st/privacy.
