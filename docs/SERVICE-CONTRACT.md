# Trusted local service contract

Entry: `src/service/index.mjs`, Node 22+, builtins only. No listeners, resident process, database access, host API access, or remote defaults.

```js
const service = await createPrismService({
  stateDir,                 // caller-owned private absolute directory
  allowedRoots: [],          // optional restriction on explicit native selections
  translationFetch: globalThis.fetch,
});
await service.dispatch(action, params); // resolves plain JSON, rejects Error
await service.close();
```

Only a trusted Node caller may invoke `files.register`; renderer RPC must exclude that action and use a native file selection mediated by the caller. An empty allowedRoots permits explicit selection of any noncredential regular file; roots alone never grant reads. File paths and `stateDir` must be absolute. Root restrictions apply to lexical and real paths together. Opaque grants last until close and never persist/export. `stateDir` authentication, ownership and Windows ACLs belong to the caller. Run one service instance per directory (no multi-process lock). Atomic writes serialize per instance, use exclusive temporary files, mode 0600, fsync and rename. Windows transient EPERM/EACCES/EBUSY replacement failures retry four times over 150ms; the committed file is never unlinked to force replacement. Directory creation uses 0700; Windows modes do not substitute for ACLs. Invalid on-disk state fails closed.

All action params default to `{}`. Mutations reject unknown properties and validate before writing. Getters return independent copies. Closed services reject dispatch. No action returns absolute selected paths or credentials. There is no HTTP range gateway; the caller can request bounded offset/length chunks over its authenticated bridge.

## Actions

`Config` contains only the following fields. Missing fields reset to these defaults on import; patch preserves omitted fields. No tokens, endpoint credentials, host model configuration or arbitrary properties are accepted. Visual settings describe requested presentation; they do not prove that a particular host/renderer supports it.

| Fields | Default | Validation |
| --- | --- | --- |
| theme | `system` | system/light/dark/obsidian/warm/crystal/alabaster/prism/dawn/midnight |
| locale, scene | `en`, `default` | nonempty strings <=80 characters, no control characters |
| motion, mascot, promptHelper, studio, effortSlider, telemetry, glow, habitat, partitions, followSystem | `true` | boolean |
| modelPicker | `2d` | off/2d/3d |
| glowIntensity | `0.5` | finite number from 0 to 1 |
| mascotSpec | `crab` | off/crab/dual/minis/quad/quad-minis, or `r:` rig grammar: unique c/k/d/w families each with count 0..4, total <=6, optional `+m`; `r:+m` is allowed |
| habitatMode | `auto` | auto/lamp/lantern/candle/campfire/crystal/starjar/cactus/hourglass/coffee/books/vinyl |
| translationMode | `off` | off/bilingual/immersive; does not configure an endpoint |
| codeFont | `default` | default/jetbrains/cascadia/sfmono |
| cornerRadius | `balanced` | sharp/balanced/soft |
| language | `en` | zh-CN/zh-TW/en/ja/ko/es/fr/de/tr |

`Partition` is `{id:string, name:string, parentId:string|null, color?:"#rrggbb"}`. IDs are service-generated UUIDs. Names <=100 characters, no control characters. Hierarchy <=3 levels, <=1000 items, no cycles/missing parents. Assignment keys are opaque host-provided thread IDs <=200 characters (the service does not verify host existence).

| Action | Params | Returns |
| --- | --- | --- |
| config.get | `{}` | `Config` |
| config.patch | partial `Config` | merged `Config` |
| config.export | `{}` | `{version:1, config:Config, partitions:{items:Partition[],assignments:Record<threadId,partitionId>}}` |
| config.import | full export, or `{config:Config}` | full export; config-only resets omitted config properties to defaults and preserves partitions |
| partitions.list | `{}` | `{items:Partition[],assignments:Record<threadId,partitionId>}` |
| partitions.create | `{name,parentId?:string|null,color?:string}` | `Partition` |
| partitions.update | `{id,name?,parentId?,color?}` | updated `Partition`; reparenting validates descendant depth |
| partitions.remove | `{id}` | `{removedIds:string[]}`; deletes entire subtree and its assignments |
| partitions.assign | `{threadId,partitionId:string|null}` | complete partition collection; null unassigns |
| files.register | `{path:absoluteString}` **trusted caller only** | `{id,name,size,modifiedAt:ISOString}` |
| files.stat | `{id}` | `{id,name,size,modifiedAt:ISOString}` after revalidation |
| files.read | `{id,offset?:0,length?:65536,encoding?:"base64"}` | `{id,offset,length,totalSize,encoding,data,eof}`; actual length in bytes, max requested 1048576, utf8 also allowed |
| wallpaper.get | `{}` | `{enabled,type,fileId}` |
| wallpaper.set | `{enabled:false}` or `{enabled:true,type:"image"|"video",fileId}` | `{enabled:boolean,type:null|"image"|"video",fileId:null|string}` |
| usage.record | `{time?,context?:{used?,limit?},primary?:{usedPercent?,resetsAt?},secondary?:{usedPercent?,resetsAt?},model?,hostId?,threadId?}` | normalized `UsageSnapshot` |
| usage.history | `{limit?:100,since?,hostId?,threadId?}` | `{items:UsageSnapshot[],retained:number,maxRetained:1000}` |
| translation.configure | `{endpoint:string|null,apiKey?:string|null,protocol?:"simple"|"openai",model?:string|null}` | translation status; null endpoint disables and clears credentials/model |
| translation.status | `{}` | `{configured:boolean,endpoint:string|null,protocol:"simple"|"openai",model:string|null,active:number}` |
| translation.translate | `{text,targetLanguage,sourceLanguage?:"auto"}` | `{translatedText,targetLanguage,sourceLanguage}` |

File safeguards: credential paths are denied before and after realpath, including `.secrets`, `.ssh`, `.env*`, token/auth JSON, config YAML, shell rc, database extensions and browser profile names. Symlink escapes and changed file identities are rejected; POSIX O_NOFOLLOW protects final open, fd identity and lexical target are checked again. Unreadable-mode files and hard links are rejected; stat/read recheck every use. OS access revocation may additionally cause open to fail. Max 1000 grants. This is defense in depth for explicit selections, not an OS sandbox against a malicious same-user process continuously racing ancestor directories. The application must not select private state as ordinary documents. UTF8 chunks can split multibyte characters; use base64 and a streaming decoder when chunking text.

Wallpaper defaults off, requires explicit registered ID and supported extension (PNG/JPEG/WebP/GIF/AVIF or MP4/WebM/MOV), and resets on restart. Extension validation does not decode/validate media; renderer must use a safe media element and never execute file content.

## Translation transport

Unconfigured/off initially. Endpoint, API key, protocol and translation model are memory-only, excluded from config exports and disk. The service never returns or logs its configured API key; transport/body exceptions are sanitized. Only `text` explicitly supplied to translate is sent. No automatic conversation scraping or host reasoning access. Text <=20000 characters, result <=80000, response <=256KiB UTF8, two active requests. Languages must be strings matching `[A-Za-z0-9_-]{1,40}`.

`simple` protocol posts `{text,targetLanguage,sourceLanguage}` and expects JSON containing a `translatedText` or `translation` string. `openai` requires an explicit model (1..100 characters from `[A-Za-z0-9_.:/-]`) and a complete caller-selected chat-completions URL; no path is appended. It posts `{model,stream:false,messages:[{role:"system",content:translationInstruction},{role:"user",content:text}]}` and reads `choices[0].message.content`. No streaming, model discovery, Responses API or provider-specific response envelope is implemented. API keys, when supplied, use the Bearer Authorization header.

Endpoint requires HTTPS public address or explicitly configured localhost HTTP (`localhost`, `127.0.0.1`, `[::1]`). Userinfo/query/hash and private/link-local/metadata destinations are rejected; DNS is checked at configuration and each request. Default transport uses Node HTTPS/HTTP with pinned lookup to the validated address, preserving hostname TLS validation, and a 15s request deadline after DNS validation. Resolver latency is controlled by the operating system. Redirects always reject and are never followed. No proxy env is used. A custom injected fetcher is caller-trusted and receives `redirect:'manual'` and a 15s timeout signal; its DNS pinning, redirect compliance, timeout handling and response buffering are the caller's responsibility. Close prevents new work and clears credentials/grants, but already executing bounded requests can finish.

## Usage history

`UsageSnapshot` is `{time,context:{used,limit},primary:{usedPercent,resetsAt},secondary:{usedPercent,resetsAt},model,hostId,threadId}`. Missing metrics and identifiers normalize to null; zero remains zero. Counts are nonnegative safe integers, percentages finite from 0 to 100, identifiers match `[A-Za-z0-9_.:-]{1,100}`. Times require ISO timestamps with seconds and timezone, optional 1..3 fractional digits; normalized output is UTC ISO. Recording without `time` uses service receipt time. Persisted snapshots must already contain their original timestamp; reload never invents one.

History retains the latest 1000 records in insertion order, including repeated observations, without generating quota or context estimates. Queries accept limits 1..1000, an inclusive `since` timestamp and exact host/thread filters; `retained` counts all stored observations before filtering. History persists locally but is excluded from portable config exports; imports preserve existing history. The service accepts caller-supplied observations and does not discover host telemetry itself.

Validation: `node --test test/service*.test.mjs`. Tests cover selected reads, credential denial, symlink escape and stale selections, revoked modes, schema-atomic imports, expanded settings, secret export exclusion, hierarchy/cycles/subtree cleanup, concurrent persistence, reload, wallpaper default, translation default/unsafe/redirect/success/concurrency, OpenAI request shape, response/language validation, usage filtering/retention, and simulated Windows sharing-violation recovery. Linux Node 22 verified; platform simulation does not replace native Windows smoke validation of ACLs, file identity and replacement semantics.
