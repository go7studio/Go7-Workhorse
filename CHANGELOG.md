# Changelog

Notable changes per release. Entries are written from the commits between
tags, so they describe what shipped rather than what was planned.

Versions follow [semantic versioning](https://semver.org/). Installers for each
release are on the [releases page](https://github.com/go7studio/Go7-Workhorse/releases):
`Go7-Workhorse-Setup-<version>.exe` for Windows and
`Go7-Workhorse-<version>-mac-arm64.dmg` or `-mac-x64.dmg` for macOS.

## [0.8.38](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.37...v0.8.38) (2026-12-31)


### Bug Fixes

* reduce startup stalls and keep chats, tabs and agent activity in sync ([#511](https://github.com/go7studio/Go7-Workhorse/issues/511)) ([3e0f29e](https://github.com/go7studio/Go7-Workhorse/commit/3e0f29eda866803e54549485a24697bfbaaf706c))

## [0.8.37](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.36...v0.8.37) (2026-12-30)


### Bug Fixes

* keep completion watchers from parsing the entire desk on oversized rosters ([#509](https://github.com/go7studio/Go7-Workhorse/issues/509)) ([f141f1e](https://github.com/go7studio/Go7-Workhorse/commit/f141f1ea3976fadbbc049ae1b72102d2a5ac4df6))

## [0.8.36](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.35...v0.8.36) (2026-12-24)


### Bug Fixes

* restore head-driven orchestration, parallel Mission waves, and strict skill matching ([#507](https://github.com/go7studio/Go7-Workhorse/issues/507)) ([a916888](https://github.com/go7studio/Go7-Workhorse/commit/a916888ba186a15e8388dc3efaaacf068c727e04))

## [0.8.35](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.34...v0.8.35) (2026-12-23)


### Bug Fixes

* separate MCP handshake and tools/call timeouts and forward abort signal ([#505](https://github.com/go7studio/Go7-Workhorse/issues/505)) ([8baab75](https://github.com/go7studio/Go7-Workhorse/commit/8baab750fb5230e77d7d1930a95f2de375a162b1))

## [0.8.34](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.33...v0.8.34) (2026-12-23)


### Bug Fixes

* sub-model orchestration targeting across all providers and honest custom model display ([#503](https://github.com/go7studio/Go7-Workhorse/issues/503)) ([a2d9c34](https://github.com/go7studio/Go7-Workhorse/commit/a2d9c346f7104b51a0d77eddb16b277071adbf55))

## [0.8.33](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.32...v0.8.33) (2026-12-22)


### Bug Fixes

* keep Grok subscription quota unknown when billing omits usage ([3c68147](https://github.com/go7studio/Go7-Workhorse/commit/3c681473dd8c456ff6f50eaa8d8afe69ac77492f))

## [0.8.32](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.31...v0.8.32) (2026-12-20)


### Bug Fixes

* stop macOS Safe Storage keychain prompts and support MiniMax M4 and DeepSeek V4.1 Flash ([1b10144](https://github.com/go7studio/Go7-Workhorse/commit/1b10144cefd70d35d5e0e5c5dda6782b4fa36d7b))
* stop macOS Safe Storage keychain prompts and support MiniMax M4 and DeepSeek V4.1 Flash ([5a75c8e](https://github.com/go7studio/Go7-Workhorse/commit/5a75c8ee6da23c5e88aecac5e720569c14e53b9f))

## [0.8.31](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.30...v0.8.31) (2026-12-18)


### Bug Fixes

* keep Grok subscription calls and meter on the same CLI ([c3faa65](https://github.com/go7studio/Go7-Workhorse/commit/c3faa65d71abee7e369420de83ab2d32834ae7e9))

## [0.8.30](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.29...v0.8.30) (2026-12-14)


### Features

* draw a chat diagram in Visualize ([aaa498e](https://github.com/go7studio/Go7-Workhorse/commit/aaa498e20add5e008bcb6f379b38813553f5fb19))
* draw a chat diagram in Visualize ([a9695bf](https://github.com/go7studio/Go7-Workhorse/commit/a9695bfa4413355baece626aad69c2807b68ba38))

## [0.8.29](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.28...v0.8.29) (2026-12-13)


### Bug Fixes

* read Cursor plan usage from the encrypted IDE login ([84c76b6](https://github.com/go7studio/Go7-Workhorse/commit/84c76b6b8251ff2e94c8172df15ec0a2f9744f74))
* read Cursor plan usage from the encrypted IDE login ([94ece2e](https://github.com/go7studio/Go7-Workhorse/commit/94ece2ec899620efb1a7a6fd113bfbf056406997))

## [0.8.28](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.27...v0.8.28) (2026-12-12)


### Bug Fixes

* paint the Workhorse desk in the royal blue of the mark ([a1bc5a7](https://github.com/go7studio/Go7-Workhorse/commit/a1bc5a7a501eaa48b1892cc3058ac731b4195c47))
* royal desk colours and tool-line elapsed time ([9209e41](https://github.com/go7studio/Go7-Workhorse/commit/9209e41e2f555cc674b06ec5d5f51768ab3c2f81))
* show how long a tool line has been running ([e93ac69](https://github.com/go7studio/Go7-Workhorse/commit/e93ac697034253a8d1b1b131bf280275432b96a6))

## [0.8.27](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.26...v0.8.27) (2026-12-12)


### Bug Fixes

* keep the picture click helper name the suite already checks ([fc223ba](https://github.com/go7studio/Go7-Workhorse/commit/fc223ba48c305c64eee75bba53cf331ce3c4c734))
* zoom a picture from the click and close the player outside the card ([f487526](https://github.com/go7studio/Go7-Workhorse/commit/f4875267ce8c36a02531199c22a4b40a6ab9a185))
* zoom a picture from the click and close the player outside the card ([e3887fb](https://github.com/go7studio/Go7-Workhorse/commit/e3887fbf68a55b34681de1ed25b4bea74056a058))

## [0.8.26](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.25...v0.8.26) (2026-12-11)


### Bug Fixes

* lighten the Workhorse horse so it reads on ink ([f7e763d](https://github.com/go7studio/Go7-Workhorse/commit/f7e763db537fc6cbd865fcd3c6dd40318f34780a))
* move the Workhorse marks onto the Go7 colours ([16b53d4](https://github.com/go7studio/Go7-Workhorse/commit/16b53d41347fcf9cc38d32a0d839f3ea0df4950d))
* move the Workhorse marks onto the Go7 colours ([7905810](https://github.com/go7studio/Go7-Workhorse/commit/7905810da78f618d5ddbb1c62e7f979dc8eab1e1))

## [0.8.25](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.24...v0.8.25) (2026-12-10)


### Features

* offer Rewind and Rewind and Resend ([1b45a7a](https://github.com/go7studio/Go7-Workhorse/commit/1b45a7a70b3d40cab37863c8f771a774edf3394d))
* offer Rewind and Rewind and Resend ([86395d6](https://github.com/go7studio/Go7-Workhorse/commit/86395d6f058f1bb714bd226816b261bef1ef592a))

## [0.8.24](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.23...v0.8.24) (2026-12-09)


### Features

* offer MiniMax M4 beside M3 ([31f65a1](https://github.com/go7studio/Go7-Workhorse/commit/31f65a134b6d21ea9ab9cfd4de4198a24de0e215))
* offer MiniMax M4 beside M3 ([1272530](https://github.com/go7studio/Go7-Workhorse/commit/12725304ff982c9c2adb7ce154d67f53940792a3))

## [0.8.23](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.22...v0.8.23) (2026-12-09)


### Features

* use the saved depth and close tabs on middle-click ([0d84651](https://github.com/go7studio/Go7-Workhorse/commit/0d84651053361199bfe515c7cd5bf7b85812459c))
* use the saved depth and close tabs on middle-click ([c7445c1](https://github.com/go7studio/Go7-Workhorse/commit/c7445c17e212bb64aab44c232e77ff64a79636bf))

## [0.8.22](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.21...v0.8.22) (2026-12-09)


### Bug Fixes

* allow external Workhorse Link runtimes to start follow-up waves on anchor chats ([f790826](https://github.com/go7studio/Go7-Workhorse/commit/f790826fa48faea6a556e74b252bee5f286ffafa))
* allow external Workhorse Link runtimes to start follow-up waves on anchor chats ([5c46439](https://github.com/go7studio/Go7-Workhorse/commit/5c46439a11e2b39077e2bf21e547bacb230fac8d))

## [0.8.21](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.20...v0.8.21) (2026-12-09)


### Bug Fixes

* add event-driven wait and progress pings to Workhorse Link ([df3b0d1](https://github.com/go7studio/Go7-Workhorse/commit/df3b0d102f37e6226ed62f401948b184347035c1))
* keep worker schema compact and preserve onMessage read-loop signature ([b48106c](https://github.com/go7studio/Go7-Workhorse/commit/b48106cc518f0f9f941addea5990e7304d024d41))
* keep Workhorse Link MCP schemas and replies lightweight ([35eb6b8](https://github.com/go7studio/Go7-Workhorse/commit/35eb6b8b912d1f2bd59d093eda73a53b25550f39))
* keep Workhorse Link MCP schemas and replies lightweight ([0336e35](https://github.com/go7studio/Go7-Workhorse/commit/0336e359b528cbab4589ec47f6b833b6d2c2444c))
* preserve continuation default sentence in compact Link instructions ([5a85df7](https://github.com/go7studio/Go7-Workhorse/commit/5a85df7c9fe67ea61be271d359b18da6de4dd449))
* support allowedBots and localOnly scoping in Workhorse Link delegation ([b15ee5e](https://github.com/go7studio/Go7-Workhorse/commit/b15ee5e38a0ea64b19870c7d8a04b049fecf42d5))
* support allowedBots and localOnly scoping in Workhorse Link delegation ([779519f](https://github.com/go7studio/Go7-Workhorse/commit/779519fa4027aa0932139438343210d19114537a))

## [0.8.20](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.19...v0.8.20) (2026-12-09)


### Bug Fixes

* filter local host model conflicts during pre-turn desk staffing ([5737e87](https://github.com/go7studio/Go7-Workhorse/commit/5737e87a3dc5c0fa8d1afc24dc679ba57a43ebc9))
* filter local host model conflicts during pre-turn desk staffing ([6f1b6f6](https://github.com/go7studio/Go7-Workhorse/commit/6f1b6f6afdeb16c6a5c0fa363b8e0ffd720a0443))

## [0.8.19](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.18...v0.8.19) (2026-12-08)


### Bug Fixes

* raise verify timeout, match split verify runs, and ease mission continuation ([572a53d](https://github.com/go7studio/Go7-Workhorse/commit/572a53d1678e8fa9e2f0819165b0127a33cac112))
* raise verify timeout, match split verify runs, and ease mission continuation ([aa9af26](https://github.com/go7studio/Go7-Workhorse/commit/aa9af262ecb8a064794830aa87845415f537f0e6))

## [0.8.18](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.17...v0.8.18) (2026-12-08)


### Bug Fixes

* report real join errors, bound chat history attachments, and allow compact with sidecar ([0b4692b](https://github.com/go7studio/Go7-Workhorse/commit/0b4692b878025dacf551e1cbd0bd784e60b7c567))
* report real join errors, bound chat history attachments, and allow compact with sidecar ([0e6d9ac](https://github.com/go7studio/Go7-Workhorse/commit/0e6d9acc3c6437eabd783189b958d4c0b33a3ae6))

## [0.8.17](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.16...v0.8.17) (2026-12-08)


### Bug Fixes

* **mission:** allow distinct parallel slices inside a live mission pass ([f1ce9e6](https://github.com/go7studio/Go7-Workhorse/commit/f1ce9e694caba4943d21983706d273cf95f6c940))
* **mission:** allow distinct parallel slices inside a live mission pass ([978f259](https://github.com/go7studio/Go7-Workhorse/commit/978f25997fae894a54b4041789796818be66085c))
* prevent duplicate attachment inlining and recover from custom context overflow ([17c5d2f](https://github.com/go7studio/Go7-Workhorse/commit/17c5d2f1a92133dd4251676a36dbe6a7d816ca44))
* prevent duplicate attachment inlining and recover from custom context overflow ([a2530e7](https://github.com/go7studio/Go7-Workhorse/commit/a2530e782eb27d593fc1663e12c37d25ebd8c64a))

## [0.8.16](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.15...v0.8.16) (2026-12-08)


### Bug Fixes

* allow orchestrator retries on failed waves and local model joins ([9936499](https://github.com/go7studio/Go7-Workhorse/commit/9936499553cf673db95d4ac1a6e3e414fa505693))
* **custom,orchestration:** recover malformed tool calls, extend local stream idle timeout, and retry transient worker errors ([445c7ad](https://github.com/go7studio/Go7-Workhorse/commit/445c7add6d2addba8a12bd1272cbdd0d39bce0d0))
* **custom,orchestration:** recover malformed tool calls, extend local stream idle timeout, and retry transient worker errors ([076778d](https://github.com/go7studio/Go7-Workhorse/commit/076778d3897c63b4b99db698493f5642a0173bd2))
* **custom:** raise OpenAI max_tokens for Qwen/local reasoning and nudge smaller writes on length truncation ([a5d20ef](https://github.com/go7studio/Go7-Workhorse/commit/a5d20ef96f6a63c25faae95fb085c44ca5d04cec))
* omit default max_tokens on local and OpenAI-compatible requests ([7000b96](https://github.com/go7studio/Go7-Workhorse/commit/7000b9662e60b1d3b0e99e1a5115f67c648f5256))
* **preface:** stamp active model ID so mid-chat model switches override stale history ([66dd88a](https://github.com/go7studio/Go7-Workhorse/commit/66dd88a2903580f84ce9c29287a5e6d19fd42c6a))
* **spark,ui:** allow parallel workers on active local model, block weight swaps, and smooth live Thinking/Working UI ([22e27bf](https://github.com/go7studio/Go7-Workhorse/commit/22e27bf032af1e55d6de4e67e1cf8f8e125c9488))
* **spark,ui:** lock local hosts to active model in parallel and smooth live work folds ([b32d3ff](https://github.com/go7studio/Go7-Workhorse/commit/b32d3ff6b04e56284594fc22968465b3ca024cf8))

## [0.8.15](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.14...v0.8.15) (2026-12-08)


### Bug Fixes

* keep the transcript still while the composer grows ([b151da2](https://github.com/go7studio/Go7-Workhorse/commit/b151da2ef9e1a518dc83320b15d20633d4b9dfe8))
* keep the transcript still while the composer grows ([4e0b59b](https://github.com/go7studio/Go7-Workhorse/commit/4e0b59b4b26dfce309ee54a6ca08c90905fcd614))

## [0.8.14](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.13...v0.8.14) (2026-12-07)


### Features

* show plan leftover and let agents read bot knowledge ([912f861](https://github.com/go7studio/Go7-Workhorse/commit/912f8615e98dee0886a69c882b7fd4e385c5bf2f))
* show plan leftover and let agents read bot knowledge ([439f6c3](https://github.com/go7studio/Go7-Workhorse/commit/439f6c3448541e0359a90686a70e4241f3942c23))


### Bug Fixes

* keep the bot knowledge tool list inside the worker budget ([aa9b196](https://github.com/go7studio/Go7-Workhorse/commit/aa9b196d35bc1912e5a07ecaa6796b49d88cbdc5))

## [0.8.13](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.12...v0.8.13) (2026-12-06)


### Bug Fixes

* finish the highlighted slash command instead of sending it ([b2f7b37](https://github.com/go7studio/Go7-Workhorse/commit/b2f7b375271c4ff7ffff5e51d073e6b79df952fd))
* finish the highlighted slash command instead of sending it ([044670e](https://github.com/go7studio/Go7-Workhorse/commit/044670ed7c9c60e74415e6f9ce97db68865de740))

## [0.8.12](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.11...v0.8.12) (2026-12-06)


### Features

* add co-resident multimodal perception tools (see, ocr, listen, watch) and macOS Vision OCR ([2f56f70](https://github.com/go7studio/Go7-Workhorse/commit/2f56f70a71dc15fc618689cf319434d04dc37662))


### Bug Fixes

* clean DeepSeek-V4 Spark I/O and add co-resident multimodal perception tools ([49d8115](https://github.com/go7studio/Go7-Workhorse/commit/49d81158ea70e0cc8cf6f205c2e2e6cfef85afe3))
* preserve verbatim custom deltas, prevent phantom continue loops, and tune local DeepSeek-V4 I/O ([0ad4fb3](https://github.com/go7studio/Go7-Workhorse/commit/0ad4fb38f3e919c519213bb0dfacad05eaff5475))

## [0.8.11](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.10...v0.8.11) (2026-12-06)


### Bug Fixes

* keep the composer caret on the painted words ([27fe33c](https://github.com/go7studio/Go7-Workhorse/commit/27fe33cc78e60bee7bb8ed3dd00fd778c465d748))
* keep the composer caret on the painted words ([b5ebcd2](https://github.com/go7studio/Go7-Workhorse/commit/b5ebcd2fcb42ca70d46b75fb841d61f9792d13fc))

## [0.8.10](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.9...v0.8.10) (2026-12-06)


### Features

* remember each bot's reply, play local clips, and show Now while work runs ([8f142a7](https://github.com/go7studio/Go7-Workhorse/commit/8f142a7f0954cd58389e96f419c361da32a14291))
* remember each bot's reply, play local clips, and show Now while work runs ([6480a54](https://github.com/go7studio/Go7-Workhorse/commit/6480a54df42687ed06efa363f447c3f4b13d0c97))

## [0.8.9](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.8...v0.8.9) (2026-12-05)


### Features

* desk perf & reliability wins, inline file menu, and Spark router cold-load support ([#447](https://github.com/go7studio/Go7-Workhorse/issues/447)) ([225bb84](https://github.com/go7studio/Go7-Workhorse/commit/225bb84e5102f150c3cbe7785c2002e7c3f649f7))

## [0.8.8](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.7...v0.8.8) (2026-12-01)


### Features

* harden worker settlement, turn receipts, and logical task-specific routing ([0d9271e](https://github.com/go7studio/Go7-Workhorse/commit/0d9271ee05a8611b88b4222b2cb504b6bbbd4dfb))

## [0.8.7](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.6...v0.8.7) (2026-12-01)


### Features

* tuck helper copy into info tips, keep Grok Fast as toggle, pin macos-15 CI, and inline handoffs ([#443](https://github.com/go7studio/Go7-Workhorse/issues/443)) ([e9e1eb0](https://github.com/go7studio/Go7-Workhorse/commit/e9e1eb06451870071289fa21d05ae40238010e7a))

## [0.8.6](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.5...v0.8.6) (2026-12-01)


### Features

* add turn receipt, fixed chat settings, and mic pause/stop fix ([#440](https://github.com/go7studio/Go7-Workhorse/issues/440)) ([68afcd4](https://github.com/go7studio/Go7-Workhorse/commit/68afcd40ef08752fea73c1aaf2a562f94687c4fc))

## [0.8.5](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.4...v0.8.5) (2026-11-30)


### Features

* harden dictation, orchestration, browser panes, stability, and InfoTip UI ([#438](https://github.com/go7studio/Go7-Workhorse/issues/438)) ([e3701bf](https://github.com/go7studio/Go7-Workhorse/commit/e3701bfa12869fd8efa66664c6c180458254254f))

## [0.8.4](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.3...v0.8.4) (2026-11-30)


### Features

* show the Worked trace as a Cursor-style timeline ([770cd72](https://github.com/go7studio/Go7-Workhorse/commit/770cd72e106e3e6d018a9f7c8823f949d7621b64))
* show the Worked trace as a Cursor-style timeline ([f712dda](https://github.com/go7studio/Go7-Workhorse/commit/f712dda6e387e040e84fd6defc19f0d0276d0c71))


### Bug Fixes

* keep the Worked scroll change off the browser and setup imports ([c40a067](https://github.com/go7studio/Go7-Workhorse/commit/c40a067b4f644f90555d60bc43e380aadf19c568))

## [0.8.3](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.2...v0.8.3) (2026-11-30)


### Features

* add subagent permission inbox, expandable tool details, and Activity drawer ([c6f35d4](https://github.com/go7studio/Go7-Workhorse/commit/c6f35d497747bae266983478bf5d34496f9fcbeb))
* add worker verification gating, retry/reassign, and stoppable background tasks ([078f927](https://github.com/go7studio/Go7-Workhorse/commit/078f927ce33223aa2553199f2ab70f07bf949299))
* enhance multi-model API keys and add encrypted external API tools ([5ad123c](https://github.com/go7studio/Go7-Workhorse/commit/5ad123c63f4593eaceea794db746afc2dcf8dbde))
* orchestration UI polish, performance pass, multi-model keys, and encrypted API tools ([7f0051e](https://github.com/go7studio/Go7-Workhorse/commit/7f0051e749df691b251ef2346299654166a6bb87))
* polish orchestration UI, subagent rows, crew tray, and plan checklist ([02f1377](https://github.com/go7studio/Go7-Workhorse/commit/02f13772e58d7e93f907b4126bd18119213be7b9))
* wire Lovart OpenAPI AK/SK HMAC auth and real preset ([5d9ce76](https://github.com/go7studio/Go7-Workhorse/commit/5d9ce76c78e51d23c299cefedcbcf4027a0fddc2))


### Performance Improvements

* narrow streaming selectors, code-split cold panels, and clean electron build artifacts ([0f3e82b](https://github.com/go7studio/Go7-Workhorse/commit/0f3e82b9c981e48f788dffbe58af965cc258e732))
* optimize PNG brand assets, lazy-load WorkshopBreakout, and compact profile MCP schemas ([467482d](https://github.com/go7studio/Go7-Workhorse/commit/467482d4fc73d1f49b12923b2e16f396181cb29d))

## [0.8.2](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.1...v0.8.2) (2026-11-29)


### Features

* align orchestration worker contracts and Custom HTTP tool parity ([9da1c2b](https://github.com/go7studio/Go7-Workhorse/commit/9da1c2b4af9ba39356fbc03557239824b8a143ec))
* audit fixes across multimodal media bridge, orchestration, computer use, and Windows mic ([1e013ca](https://github.com/go7studio/Go7-Workhorse/commit/1e013ca484096c75058bcd9e7106e85139ad0604))
* bridge video and audio through the harness for API and ACP agents ([17c2f9d](https://github.com/go7studio/Go7-Workhorse/commit/17c2f9d1ec3d94a1604b8a25ba8e12c7bebbe857))
* harden multi-session computer use across workers, Cursor, and OS helpers ([82f688c](https://github.com/go7studio/Go7-Workhorse/commit/82f688cad0790b8330916dc170cde513acc696c9))


### Bug Fixes

* harden MediaFocus audio/geometry, async ffprobe waveforms, and inline media ([1861b70](https://github.com/go7studio/Go7-Workhorse/commit/1861b70f2cf6746eb72b9bce78291b353e23030c))
* harden Windows/Mac microphone authorization, device switching, and PCM capture ([98c7ed1](https://github.com/go7studio/Go7-Workhorse/commit/98c7ed1a23e768d77ec71173cd397c407f2b665d))
* preserve ACP video derivedImages with summary text and register permission waiter before emit ([48950de](https://github.com/go7studio/Go7-Workhorse/commit/48950de42d6a58d0783f2c3c58ebf25d6ea000a9))
* preserve routingMode and opening rule sentence contracts ([fe0c7ab](https://github.com/go7studio/Go7-Workhorse/commit/fe0c7ab15c896cf2da1b34285e9bd210407ce036))
* stabilize Dev app signing and suppress Dev Keychain prompts ([58ccf2d](https://github.com/go7studio/Go7-Workhorse/commit/58ccf2defb85fabb43d8a1a9a3bec3efbfc2d267))

## [0.8.1](https://github.com/go7studio/Go7-Workhorse/compare/v0.8.0...v0.8.1) (2026-11-29)


### Features

* edit a posted clip in the chat ([1235b43](https://github.com/go7studio/Go7-Workhorse/commit/1235b43625462beb23b0b0a546a210ff60dfacd9))
* edit a posted clip in the chat ([24e5ad2](https://github.com/go7studio/Go7-Workhorse/commit/24e5ad2f56003c45c48359fa8222dacfb07e7c7e))


### Bug Fixes

* keep the clip editor on the desk scale ([3685ed2](https://github.com/go7studio/Go7-Workhorse/commit/3685ed21b62c490911cfd6f22731a0dab15d39ed))

## [0.8.0](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.18...v0.8.0) (2026-11-28)


### Features

* open Browser as the place for Review, Terminal, 3D, Blender, and Workshop

### Bug Fixes

* keep a refused command from ending the turn

## [0.7.18](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.17...v0.7.18) (2026-11-25)


### Bug Fixes

* keep Windows chat dictation listening until words arrive ([223735c](https://github.com/go7studio/Go7-Workhorse/commit/223735cc87c5be673a64340226dcbf20e702e5cf))
* typecheck the dictation exit assertion ([92f6275](https://github.com/go7studio/Go7-Workhorse/commit/92f62751acd6d00264c4bc5856fcc59dd1b6dfba))

## [0.7.17](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.16...v0.7.17) (2026-11-21)


### Features

* keep Computer on across chats, spawns, and restarts ([96b1c5e](https://github.com/go7studio/Go7-Workhorse/commit/96b1c5eb3faf3dd2d6f858df5268bd7af0640564))


### Bug Fixes

* keep the segmented session sheet ([8839896](https://github.com/go7studio/Go7-Workhorse/commit/88398964d2d5819b5fa1829343eac3de4738938e))
* keep the segmented sheet on the desk's style scale ([f299925](https://github.com/go7studio/Go7-Workhorse/commit/f299925febee3b3fd62d6b5af79cce772e1a9214))
* quiet chat settings into segmented controls ([880dae4](https://github.com/go7studio/Go7-Workhorse/commit/880dae43ba75406ef1677b1a6692671d110d3851))
* restore the effort helpers the session sheet still calls ([8d346ea](https://github.com/go7studio/Go7-Workhorse/commit/8d346eaf1b047b266769f6cc576478057660f566))
* restore the session sheet the Computer commit broke ([312636d](https://github.com/go7studio/Go7-Workhorse/commit/312636d325dd156e217852d6a72a17230e781de8))

## [0.7.16](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.15...v0.7.16) (2026-11-20)


### Bug Fixes

* show the Windows approval prompt for a per-machine update ([8032636](https://github.com/go7studio/Go7-Workhorse/commit/8032636e9e5b9f638f4e5fe18ed9b9e5404eae26))

## [0.7.15](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.14...v0.7.15) (2026-11-17)


### Bug Fixes

* a cancelled plan lane is ready to run again ([674b394](https://github.com/go7studio/Go7-Workhorse/commit/674b39421afef4eb612c27b6c6120ab92d0a7443))
* ask before a Computer click, and keep GUI launches off while Computer is off ([ed9aa9c](https://github.com/go7studio/Go7-Workhorse/commit/ed9aa9c16c16fa966dd75537be4952d4a09f0708))
* feed the Windows recognizer 16 kHz speech from a chosen microphone ([a232135](https://github.com/go7studio/Go7-Workhorse/commit/a232135a4edb5899f275eea88c2ea6d811f74055))
* keep the custom host folder check on the filtered MCP list ([9e5dc3b](https://github.com/go7studio/Go7-Workhorse/commit/9e5dc3bcaaba6c71a30561393043026969b7336d))
* load slash skills and stop guessing context windows ([7944dc5](https://github.com/go7studio/Go7-Workhorse/commit/7944dc53c7dfbb3fab05769af74e4a8e4039cb27))
* paste keeps the words, and a preview names the file ([6ba9b92](https://github.com/go7studio/Go7-Workhorse/commit/6ba9b9218846cae0cedec67d554e3b1588220b0d))
* retry a late picture, and play a dropped clip ([0c16be3](https://github.com/go7studio/Go7-Workhorse/commit/0c16be3eaddc9924b3921a4c171c8a64021623b8))
* satisfy the test typecheck after the computer and plan repairs ([c10d455](https://github.com/go7studio/Go7-Workhorse/commit/c10d455468823de1d74725dd4d645f8d106722ac))
* skip MCP servers a seat cannot call ([9046b77](https://github.com/go7studio/Go7-Workhorse/commit/9046b77b6f8b3913884d812f933961fa04ca3954))
* skip unchanged desk, transcript, and learning work on save ([296102e](https://github.com/go7studio/Go7-Workhorse/commit/296102eb4b80cfb3a6b8fba1177e4e07f46f1b64))

## [0.7.14](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.13...v0.7.14) (2026-11-16)


### Bug Fixes

* bind a spawn to its folder and wait for the current run ([84f3c69](https://github.com/go7studio/Go7-Workhorse/commit/84f3c699a127bed7c6a71739786cdde016f2d386))
* keep Windows dictation on the local recognizer ([68f58e2](https://github.com/go7studio/Go7-Workhorse/commit/68f58e26db620d0cbdd46e3a204ef97cf28101ab))
* play a local clip in the chat bubble ([f7d25d1](https://github.com/go7studio/Go7-Workhorse/commit/f7d25d1a9b13e198a05fbee22263937d8facfb66))
* try the offline Windows recognizer before voice typing ([3909a0a](https://github.com/go7studio/Go7-Workhorse/commit/3909a0a5a932464d3904683eca5f09bf356d8add))
* type the checker wait row with its run ([0bc2b77](https://github.com/go7studio/Go7-Workhorse/commit/0bc2b7728c58e6203d27e576afa6261cc89578c3))

## [0.7.13](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.12...v0.7.13) (2026-11-16)


### Features

* desk assigns the worker and loads foreign MCP configs ([cc85a2f](https://github.com/go7studio/Go7-Workhorse/commit/cc85a2f89af4a1d006cb5ef6099e3c722f4541c9))
* hand Cursor MCP servers to agents with real paths ([a8bb0e4](https://github.com/go7studio/Go7-Workhorse/commit/a8bb0e4d532f7c92fb75984511fb092836f9b582))


### Bug Fixes

* allow a spawn when the orchestrator perceives the ask ([315ef2c](https://github.com/go7studio/Go7-Workhorse/commit/315ef2c671d7e3e46880a47bb8a5bb17084090fd))
* ask Windows for Online speech recognition before the mic goes quiet ([117fb9d](https://github.com/go7studio/Go7-Workhorse/commit/117fb9d592a7d5230c48fb7b5ffa13c3c42c368d))
* keep the composer editable while dictation is listening ([5cf98dd](https://github.com/go7studio/Go7-Workhorse/commit/5cf98dd59fa120e4ec9326b968f78feda9530823))
* let Windows right-click Paste read the clipboard ([61b5016](https://github.com/go7studio/Go7-Workhorse/commit/61b50160cb00809afa722becd3c8ed1ca499b9e9))

## [0.7.12](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.11...v0.7.12) (2026-11-13)

### Features

* opt in to Crew from Settings → Profile to share a project through a chosen folder, with local credentials and permissions kept on each desk ([#420](https://github.com/go7studio/Go7-Workhorse/pull/420))

### Bug Fixes

* retain opening context in a warm agent session without sending it again on each continuation; preserve live project changes, attachments and retry behavior ([#419](https://github.com/go7studio/Go7-Workhorse/pull/419))
* add uncached request costs correctly across native usage batches, while keeping unknown provider costs unknown ([#419](https://github.com/go7studio/Go7-Workhorse/pull/419))
* open local page links on Windows and preserve formatted link labels ([#390](https://github.com/go7studio/Go7-Workhorse/pull/390))
* preserve shared journals on read failures and stop Crew sync when disabled, left or moved ([#420](https://github.com/go7studio/Go7-Workhorse/pull/420))
* accept Gemini's single meter mark now that login is gone ([989c876](https://github.com/go7studio/Go7-Workhorse/commit/989c876ed5ddcbfb25adff461fdfad99a4ad0469))
* dictate on Windows with the desktop speech recognizer ([e70fe93](https://github.com/go7studio/Go7-Workhorse/commit/e70fe933ff13eb59f798692399515dcbcc37548c))
* dictate on Windows with the desktop speech recognizer ([5cc03dd](https://github.com/go7studio/Go7-Workhorse/commit/5cc03ddf93bc2935060282cb9026506769d5a1cb))
* keep Chrome allowed after a restart, on this chat or every chat ([e387b1b](https://github.com/go7studio/Go7-Workhorse/commit/e387b1b56c85e6a201dcb2c051b63639327edd37))
* keep Windows dictation, Computer, and Chrome on their desktop paths ([f017296](https://github.com/go7studio/Go7-Workhorse/commit/f017296c0a5b1a5d372091006931ab30959b1224))
* let the Chrome allow pass the desk checks ([ac67a74](https://github.com/go7studio/Go7-Workhorse/commit/ac67a743bcd827cc21f06e18c26850ad01e915dd))
* let Windows scroll both axes, and keep join text off the sidebar ([6a824d6](https://github.com/go7studio/Go7-Workhorse/commit/6a824d6803914ba9215660b685e7c717a31d4769))
* remove Google Gemini login so the desk cannot launch agy ([3966048](https://github.com/go7studio/Go7-Workhorse/commit/39660487c18e40d3e89e549f464df63003b52b23))

### Dependencies

* update Electron, Vite, MCP SDK and eleven transitive dependency groups ([#420](https://github.com/go7studio/Go7-Workhorse/pull/420))

## [0.7.11](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.10...v0.7.11) (2026-11-12)


### Features

* add a per-chat Computer seat for Mac and Windows ([7db91de](https://github.com/go7studio/Go7-Workhorse/commit/7db91de06cdd6db4c06a9d56e4b220eda999bff0))
* allow a chat to control installed Chrome ([bae7ea6](https://github.com/go7studio/Go7-Workhorse/commit/bae7ea64fe34583e8a080973c1a4e9e9ebeef720))
* chat-owned background browser when Chrome is declined ([c0c8919](https://github.com/go7studio/Go7-Workhorse/commit/c0c89191d3ffc5c56004370f6d1851765b831520))
* desk package for Fast, mic, Computer, browser, and orchestration ([0b45d85](https://github.com/go7studio/Go7-Workhorse/commit/0b45d853113a350a2541fd491242a5aeef56a132))
* Fast call option, model-switch restart, and Edit on Next ([9c8ffd0](https://github.com/go7studio/Go7-Workhorse/commit/9c8ffd057e31941761b0877072aa42f542f744bc))
* type spoken words into the unsent composer draft ([75cdf9d](https://github.com/go7studio/Go7-Workhorse/commit/75cdf9d505e86a4233be0ceaa09987ef4a019b71))


### Bug Fixes

* a confirmation already carries the spawn law ([a28bc17](https://github.com/go7studio/Go7-Workhorse/commit/a28bc17153a976ce13587eeebe238247de2e8602))
* a server name is not a Computer grant ([c7bb761](https://github.com/go7studio/Go7-Workhorse/commit/c7bb761c696a6ee481c119d28e822b4c4497a426))
* admit an assignment already given, and fail a Cursor login refusal ([fbfda21](https://github.com/go7studio/Go7-Workhorse/commit/fbfda21f6a64baef8893e10682724253d041bf24))
* bundle the on-device dictation helper in the Mac app ([7596264](https://github.com/go7studio/Go7-Workhorse/commit/75962645200a8d96aaba6ef89ec8b2e18d1f31cc))
* fail a missing browser driver and ask before a background browser starts ([a1fb7f1](https://github.com/go7studio/Go7-Workhorse/commit/a1fb7f1821f3cf8662820180f57bb8c13e7a5b10))
* group spawn options already hide the Windows console ([9788601](https://github.com/go7studio/Go7-Workhorse/commit/9788601ed1723d967c53af40cf21158a0d6988f2))
* keep a running plan open so a cancelled lane restarts ([1ec93b5](https://github.com/go7studio/Go7-Workhorse/commit/1ec93b5654ca70fee98e1cca5cdfa33a7a63ff98))
* keep a spoken draft when OS speech will not start ([e0feaba](https://github.com/go7studio/Go7-Workhorse/commit/e0feaba0b24d46638ece69f02c9989a612d7a891))
* keep Playwright out of the desktop bundle ([8df2ebd](https://github.com/go7studio/Go7-Workhorse/commit/8df2ebdd8259037f4e7a006708bddc987e8ac112))
* keep Playwright out of the desktop bundle ([569e0ea](https://github.com/go7studio/Go7-Workhorse/commit/569e0ea5d203738db2338c4b29d49dd08e8ae590))
* keep queue CSS selectors in the desk census ([f966bf1](https://github.com/go7studio/Go7-Workhorse/commit/f966bf14cb1c02dd1a19c1abda9dc1f58aed9d4c))
* keep the mic button on the corner scale ([09fa773](https://github.com/go7studio/Go7-Workhorse/commit/09fa7732d7dc3c34f7db1f9467820b594e1335f9))
* keep the mic level as a short waveform beside the button ([3929b54](https://github.com/go7studio/Go7-Workhorse/commit/3929b54249612edd1ec7c721b7e556a51bb7f4bf))
* keep the orchestration proof inside the test typecheck ([7e143da](https://github.com/go7studio/Go7-Workhorse/commit/7e143da52d35dab09bbd2ca797a1eac13a3f7560))
* let a desk chat call Computer through Electron main ([6392b84](https://github.com/go7studio/Go7-Workhorse/commit/6392b845afa911fbe35322e85dcc74cec0d5909e))
* let a stuck plan be dropped from the chat ([b33feb7](https://github.com/go7studio/Go7-Workhorse/commit/b33feb7f5ca1b6c0ca9d3875aa9b69ce6d0069f0))
* list Playwright in the third-party notices ([878129e](https://github.com/go7studio/Go7-Workhorse/commit/878129ea617b60a747699fcddd07db65cff0a483))
* match the quit drain and the drop hint after the mic move ([9112d89](https://github.com/go7studio/Go7-Workhorse/commit/9112d8995b03942f6080cc760cffc1a983a258d3))
* pack Chromium so a declined browser opens in the installed desk ([9e3a16a](https://github.com/go7studio/Go7-Workhorse/commit/9e3a16a35d420b57863405dfd44e02285baff8e2))
* queue a worker behind a shared lease or a cancel ([753651a](https://github.com/go7studio/Go7-Workhorse/commit/753651ae37df07b747fc9bab6a8e590e982adc0e))
* remember a microphone grant for the rest of the app run ([956a92b](https://github.com/go7studio/Go7-Workhorse/commit/956a92bf8ed9fc853fbf896f603537003141ba18))
* resume an unfinished assignment without asking again ([6266085](https://github.com/go7studio/Go7-Workhorse/commit/62660857ed8bf528eab3be542c1965d3d7ad8520))
* treat a named lane start as a request for workers ([405f73c](https://github.com/go7studio/Go7-Workhorse/commit/405f73c25369dd8433b95836686a53789b2e7cf0))
* type the mic draft while Listening shows in the composer ([2f8440c](https://github.com/go7studio/Go7-Workhorse/commit/2f8440cd084d363f5e59af4dec9e5b607657b2be))
* typecheck Chrome allow on the current spawn options ([c6666be](https://github.com/go7studio/Go7-Workhorse/commit/c6666be24916029c2623657838b804082c1592b4))
* typecheck the background browser spawn mocks ([f6bf9d7](https://github.com/go7studio/Go7-Workhorse/commit/f6bf9d70a19feddca0044b2846224b9e52b4b766))

## [0.7.10](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.9...v0.7.10) (2026-11-06)


### Features

* inspect external Workhorse activity ([3e2bdb7](https://github.com/go7studio/Go7-Workhorse/commit/3e2bdb75fa45efd7fce9993dfbae321e93c3dbbf))
* keep Inspect workers after the call log rolls off ([0f23467](https://github.com/go7studio/Go7-Workhorse/commit/0f23467417dc309cc0e408f5a948b27899e0a195))
* open Inspect as a workspace of callers and transcripts ([3ad82ae](https://github.com/go7studio/Go7-Workhorse/commit/3ad82ae130408d46beca0cbb7dc5a5e8342d7551))
* open Inspect from the brand and keep Link off the chat list ([b309840](https://github.com/go7studio/Go7-Workhorse/commit/b3098401fa7f13d39025a90b74eb619d2ddf947d))
* scroll Inspect and show the worker bill ([27b5110](https://github.com/go7studio/Go7-Workhorse/commit/27b5110591ff9c224105bde00f80f1e8029613e6))
* show the Inspect mark in the place menu ([caf47ee](https://github.com/go7studio/Go7-Workhorse/commit/caf47ee2703be0980252dd3143f6381047ed13d0))
* speak Inspect in plain traffic language ([337a0b3](https://github.com/go7studio/Go7-Workhorse/commit/337a0b3bff60abf5ad9cb32cd9b866f8c8a3eacd))
* switch the desk and Inspect from one menu ([f4e3e1b](https://github.com/go7studio/Go7-Workhorse/commit/f4e3e1b05d8a5b14ba20d241e35539a3321eefe8))


### Bug Fixes

* attribute Inspect workers only to real invocations ([8dabfe7](https://github.com/go7studio/Go7-Workhorse/commit/8dabfe7fec8462cbd9369405a5924b277e0ca152))
* keep Inspect compatible with desk checks ([879c8e0](https://github.com/go7studio/Go7-Workhorse/commit/879c8e044c50f686e0c0cdd64c09219fc55df3a3))
* keep one horse on the desk header ([40b1d57](https://github.com/go7studio/Go7-Workhorse/commit/40b1d57516581099c12521a42736ffc2bf23dec6))

## [0.7.9](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.8...v0.7.9) (2026-10-27)


### Features

* call Claude models through the Anthropic Messages API ([ad1786e](https://github.com/go7studio/Go7-Workhorse/commit/ad1786e19ba9eee43919ac089a747cb35ef83934))


### Bug Fixes

* heavy call load stalled saves, learning scans, and live transcripts ([30492e8](https://github.com/go7studio/Go7-Workhorse/commit/30492e8902f32c3535bda6e7c75194124238cf80))
* keep refused bots on the list and name the Max Console grant ([100446d](https://github.com/go7studio/Go7-Workhorse/commit/100446da340266546bc8c900cb8eb4212aa5b3fc))

## [0.7.8](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.7...v0.7.8) (2026-10-23)


### Features

* expose subscription readiness and scoped MCP inventory through Link ([cea5f07](https://github.com/go7studio/Go7-Workhorse/commit/cea5f077100e89d8255548fff3c5dee20c2bd704))

## [0.7.7](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.6...v0.7.7) (2026-10-17)


### Bug Fixes

* preserve Gemini reply text through streaming ([262cf70](https://github.com/go7studio/Go7-Workhorse/commit/262cf7027941b6f9ea81715b71bc2b64e20dd31a))
* preserve native Gemini text through renderer streaming ([7cc2e2c](https://github.com/go7studio/Go7-Workhorse/commit/7cc2e2c912963b70f1692e05eee3cc5419d226be))
* retain literal Gemini replies when a turn closes ([16a6295](https://github.com/go7studio/Go7-Workhorse/commit/16a629502b5e93889b270b1c423b648eb6287149))

## [0.7.6](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.5...v0.7.6) (2026-10-17)


### Bug Fixes

* preserve Gemini MCP scopes in settings and runtime choices ([7dff67c](https://github.com/go7studio/Go7-Workhorse/commit/7dff67ccae1344249c61df439959ed8d8113bfe1))
* preserve Gemini tool assignments in settings ([ec27a4a](https://github.com/go7studio/Go7-Workhorse/commit/ec27a4a1d2a93fc277f153639a78334a9c705355))

## [0.7.5](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.4...v0.7.5) (2026-10-17)


### Features

* add Blender environment MVP with 3D viewer panel ([4830518](https://github.com/go7studio/Go7-Workhorse/commit/4830518a82b4f0b09fa16680f949359d8e8e049d))
* add Gemini through the Antigravity CLI ([8ba0fa1](https://github.com/go7studio/Go7-Workhorse/commit/8ba0fa122cb4d79f17f8cf8f5e31553e9cb07744))
* add Gemini through the Antigravity CLI ([480e45a](https://github.com/go7studio/Go7-Workhorse/commit/480e45a2e19fa140239ee4509ce221c7e061d2d4))
* ship verified Gemini tools and persistent model previews ([61608f0](https://github.com/go7studio/Go7-Workhorse/commit/61608f0735727fa45d2bdabd6052c1e5467cba9b))
* show a preview file in the chat and send the marks ([5a7be6e](https://github.com/go7studio/Go7-Workhorse/commit/5a7be6e5ee4a4862652366f97c594ad843aeb5b4))


### Bug Fixes

* attach Gemini MCP tools without leaking server credentials ([d9d6c85](https://github.com/go7studio/Go7-Workhorse/commit/d9d6c85f008cb2e0b44906359db3319fe696324d))
* confine preview dependency reads to their explicit project root ([380a343](https://github.com/go7studio/Go7-Workhorse/commit/380a343b6e763c07d97dd69144e72c780fd7191e))
* include Blender in the eval command contract ([bb880b1](https://github.com/go7studio/Go7-Workhorse/commit/bb880b1a677b1f1809c26c4399ecb7419ce3c9f3))
* persist preview marks and render scoped live assets ([24f1082](https://github.com/go7studio/Go7-Workhorse/commit/24f108287c41982df70d384f88616b64d561cd18))
* preserve Gemini response tails and resumed usage ([7dbdd1f](https://github.com/go7studio/Go7-Workhorse/commit/7dbdd1fc1f2ad8eba36fd844f9480992180edcf4))
* preview tools acknowledge real loads and capture safe artifacts ([80697fb](https://github.com/go7studio/Go7-Workhorse/commit/80697fb3ee357ee6d2ba8071b6370c8d48fdf420))
* preview visibility follows live renderer acknowledgements ([ff2b5c7](https://github.com/go7studio/Go7-Workhorse/commit/ff2b5c7813f4ca4de5bc550e10080467bc6e257e))
* refresh sidebar visibility for preview-only chats ([e1382fd](https://github.com/go7studio/Go7-Workhorse/commit/e1382fd3947255bfd81ad60995c2f269e21fb805))
* render 3D previews on demand with numbered marks ([cbdaaff](https://github.com/go7studio/Go7-Workhorse/commit/cbdaaffd1765d819f98fbdf83b2aa96eff58d7fc))
* resolve agy with the platform's own path rules ([8d5566b](https://github.com/go7studio/Go7-Workhorse/commit/8d5566bdfe98d2977317d6e9b5f5a33c7b9d7032))
* retain chats used for previews before their first message ([6e704e8](https://github.com/go7studio/Go7-Workhorse/commit/6e704e88d100ab5544125734d1b833c73acf768c))
* retire legacy Opus 5 from automatic selection ([ebb1731](https://github.com/go7studio/Go7-Workhorse/commit/ebb173141bbbb3cfe06c7e19b42ab52fe10e39ce))
* retire legacy Opus 5 from automatic selection ([2e21558](https://github.com/go7studio/Go7-Workhorse/commit/2e2155889dc6943e46d9bf3315a6d02928e81f73))

## [0.7.4](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.3...v0.7.4) (2026-10-13)


### Bug Fixes

* keep Chat settings corners on the radius scale ([e4c3ed7](https://github.com/go7studio/Go7-Workhorse/commit/e4c3ed7de575dda6052cc0f3d246278e1cc313bf))
* start Grok chats on the 500k window and fit Chat settings ([6343e53](https://github.com/go7studio/Go7-Workhorse/commit/6343e53edb3040149c8f2eb7cfff869ba69d90e1))
* start Grok chats on the 500k window and fit Chat settings ([20b99cc](https://github.com/go7studio/Go7-Workhorse/commit/20b99cc84ca7881bb7f1933ce073b56bb96512c9))

## [0.7.3](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.2...v0.7.3) (2026-10-12)


### Features

* pick a Grok context window and share a team journal ([335ac8e](https://github.com/go7studio/Go7-Workhorse/commit/335ac8eddcdaae600a29604caf43c95873cf6f66))
* pick a Grok context window and share a team journal ([f3ab932](https://github.com/go7studio/Go7-Workhorse/commit/f3ab932d3b3eb9d33f27cf2333029d71fb2620e5))

## [0.7.2](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.1...v0.7.2) (2026-09-29)


### Features

* add bounded TypeSafe Jev MCP tool bridge ([bf729a8](https://github.com/go7studio/Go7-Workhorse/commit/bf729a828fa7d2eb2519dd7507d9de376efeda2d))


### Bug Fixes

* always skip spent bots when spawning workers ([7d2293c](https://github.com/go7studio/Go7-Workhorse/commit/7d2293ca8a93cb438d07b9011658bbd99a7f0548))
* cap Jev MCP calls for bounded runs ([64446a6](https://github.com/go7studio/Go7-Workhorse/commit/64446a68c5ec3ce49e0b317ef52f876b1892247f))
* cover fresh strict-output workers and narrow detection ([c3d46eb](https://github.com/go7studio/Go7-Workhorse/commit/c3d46ebb8761ea1c8517c89a0311a61a24e13cdd))
* drag the window from the Workshop header ([8c67a2a](https://github.com/go7studio/Go7-Workhorse/commit/8c67a2a919e38ea0672c412a0af31145e968b30c))
* let a live orchestrator replace cancelled workers in the same turn ([9b1c551](https://github.com/go7studio/Go7-Workhorse/commit/9b1c551cd90912b94135a8351212bc73d1eb9bb9))
* mount the Workshop rail only on a chat ([5362a18](https://github.com/go7studio/Go7-Workhorse/commit/5362a18955ba492df416820968512d21c92dfa3c))
* respect strict worker output schemas ([3babace](https://github.com/go7studio/Go7-Workhorse/commit/3babace18a1800bf0f3267248fa910cbaee1cdc3))
* retain unattributed tool results without duplicate rows ([d216c3f](https://github.com/go7studio/Go7-Workhorse/commit/d216c3fc01f8665b685510e6a20236fdee05d77d))
* return uncapped Jev bridge receipts ([f582a7b](https://github.com/go7studio/Go7-Workhorse/commit/f582a7bc39d2015709a3dca21410152afe9e72a6))
* share Jev call budget across MCP restarts ([1cb7ed2](https://github.com/go7studio/Go7-Workhorse/commit/1cb7ed2d917aa5c978677877eb27535091875e13))
* skip spent bots, Workshop drag and rail, cancel-then-continue, hot save ([1e6883a](https://github.com/go7studio/Go7-Workhorse/commit/1e6883a8ffe6e24c4a43d15428910042be1ace13))
* start Jev MCP bridge on Windows paths ([4a885b3](https://github.com/go7studio/Go7-Workhorse/commit/4a885b37b039022641ceaebc1bdae39ea2ffbfda))
* stop a hot save from cloning every chat while one is running ([da21eb6](https://github.com/go7studio/Go7-Workhorse/commit/da21eb6a204e3b7735ead031cabed425e0bc5165))
* stop labeling tool results as call arguments ([f400945](https://github.com/go7studio/Go7-Workhorse/commit/f400945d0f5811d1ec29ac1f754c65b69a7e83bf))

## [0.7.1](https://github.com/go7studio/Go7-Workhorse/compare/v0.7.0...v0.7.1) (2026-09-24)


### Features

* a finished worker says what it left, and Settings shows the folders the desk keeps ([#359](https://github.com/go7studio/Go7-Workhorse/issues/359)) ([c94684f](https://github.com/go7studio/Go7-Workhorse/commit/c94684f0626e3928cc4011972b2ec73e6ca51c34))
* a judge scores each mission report's text, and never calls it verified ([#353](https://github.com/go7studio/Go7-Workhorse/issues/353)) ([fc8a9d5](https://github.com/go7studio/Go7-Workhorse/commit/fc8a9d58ca3aa77eadfb5ff3e630da245490ae1c))
* a mission can carry a cost cap and the desk honours it between passes ([#318](https://github.com/go7studio/Go7-Workhorse/issues/318)) ([63ece35](https://github.com/go7studio/Go7-Workhorse/commit/63ece3555aaf06d5135922108ec5e7454ce2977f))
* a model the vendor offers reaches the desk without a release ([9fbea1b](https://github.com/go7studio/Go7-Workhorse/commit/9fbea1b81c8fa1e988214cb6822655f87fc1e37b))
* a project folder in a call wears what its linked chat row wears ([9ccc480](https://github.com/go7studio/Go7-Workhorse/commit/9ccc480ce503f647638198c421ef6ec5e8f299b2))
* a released worker folder is kept in git before it goes, and resuming brings it back ([#361](https://github.com/go7studio/Go7-Workhorse/issues/361)) ([5c533c6](https://github.com/go7studio/Go7-Workhorse/commit/5c533c684939ce1289ea7c5affd44df6f2f69ef0))
* add DGX Spark bot, collect /v1/models, ship dgx-spark skill ([#325](https://github.com/go7studio/Go7-Workhorse/issues/325)) ([7e84a31](https://github.com/go7studio/Go7-Workhorse/commit/7e84a31291178ea9cd5e076f242041e0f2feffea))
* add persistent debug execution mode ([74c6280](https://github.com/go7studio/Go7-Workhorse/commit/74c62806f1352435c9b30fde1d86da77c0d84a5f))
* add persistent debug execution mode ([036c702](https://github.com/go7studio/Go7-Workhorse/commit/036c7024ee168be1e1fcebe7908ca1ad0a4b8706))
* attach folders, inherit workspace, keep Usage 5h ([#328](https://github.com/go7studio/Go7-Workhorse/issues/328)) ([653e1a0](https://github.com/go7studio/Go7-Workhorse/commit/653e1a07dc598eaaaed27cec7cf19cd2bc8b5729))
* bill Cursor chats from the dashboard ledger join ([a38d46d](https://github.com/go7studio/Go7-Workhorse/commit/a38d46d1073f53686ad23daefd7dd94ed80e55b1))
* Bot knowledge rubric, multi-domain view, 5-hour window holds, per-chat workshop packs ([8cdb81b](https://github.com/go7studio/Go7-Workhorse/commit/8cdb81b9ae9e8d1150d5ba01ea18e972427287a1))
* bots are scored out of 100 on a steep curve, with the Agent Arena mixed into every domain ([0516eac](https://github.com/go7studio/Go7-Workhorse/commit/0516eacf450f7f95afe9eaa85bc15c17f55f8fc1))
* Connect Cursor writes Workhorse Link into mcp.json ([c42ab04](https://github.com/go7studio/Go7-Workhorse/commit/c42ab0479d592dbb2d9e00cced58a1ffb59a892b))
* Connect Cursor writes Workhorse Link into mcp.json ([e8b5230](https://github.com/go7studio/Go7-Workhorse/commit/e8b523001530a64f5a61bc99feb327ab82a1c761))
* continue named workers, spawn picker, project drag, unbounded runs ([004c75b](https://github.com/go7studio/Go7-Workhorse/commit/004c75bf11791125f66654cd848cd93d8f757f86))
* continue named workers, spawn picker, project drag, unbounded runs ([5d1f497](https://github.com/go7studio/Go7-Workhorse/commit/5d1f4974c14e124a12e3d1a322416c8c0deefe0e))
* **custom:** pick, test and route every model a multi-model host serves ([66e788c](https://github.com/go7studio/Go7-Workhorse/commit/66e788c3024a25417dbebb09a8f65c1a6cf0e015))
* decide a delegation's access at the call, not on a card ([43499b7](https://github.com/go7studio/Go7-Workhorse/commit/43499b7e833f7a854cc4669f5d32d81d6881fa17))
* deliver Grok Bot answers that outlive the shim's wait ([#204](https://github.com/go7studio/Go7-Workhorse/issues/204)) ([ad295ba](https://github.com/go7studio/Go7-Workhorse/commit/ad295bad3053ecd7ee7cc4bf385a1a94089a8603))
* desk access default paths through inbound CLI and MCP ([9635b6d](https://github.com/go7studio/Go7-Workhorse/commit/9635b6d11f08ecfc9bed1064890f737ed321ba26))
* desk access default paths through inbound CLI and MCP ([dc2f330](https://github.com/go7studio/Go7-Workhorse/commit/dc2f330cb48180ea53b858ae5a6c4a3ab92db18c))
* **desk:** Wait for agents stays Always allow, Grok tasks stay on the chat, crew chip sits left ([#306](https://github.com/go7studio/Go7-Workhorse/issues/306)) ([78af9cd](https://github.com/go7studio/Go7-Workhorse/commit/78af9cd28914f4d2f11bcf7ee15ae6a9b0976535))
* gate campaigns and enforce worker paths ([838fb36](https://github.com/go7studio/Go7-Workhorse/commit/838fb3612e2608dce06560fa695d936aacd9dcb3))
* **link:** status and the join report spend; the default chat list stays small ([#296](https://github.com/go7studio/Go7-Workhorse/issues/296)) ([a5c74ac](https://github.com/go7studio/Go7-Workhorse/commit/a5c74ac11d2dd19a897d5f9ed65465624583286c))
* live crew horses, one-at-a-time queue, Cursor Fable spawn ([#291](https://github.com/go7studio/Go7-Workhorse/issues/291)) ([50491a0](https://github.com/go7studio/Go7-Workhorse/commit/50491a086599ede0d8ef676560be33d71970b7af))
* **llms:** a bot you switch off leaves the grid ([#308](https://github.com/go7studio/Go7-Workhorse/issues/308)) ([ffdb948](https://github.com/go7studio/Go7-Workhorse/commit/ffdb94817e7ac8f9ffa127fd941633f632b3e4a0))
* make skills and chat identity feel native ([9b3f0ec](https://github.com/go7studio/Go7-Workhorse/commit/9b3f0ecf236de36c155e5bc460a587c28f7277bb))
* **models:** Fable 5.1 and GPT-6 Astra reach the picker, routing, and Link ([fa76bfd](https://github.com/go7studio/Go7-Workhorse/commit/fa76bfdef9a66bfe1c17ef309577c5b3be755428))
* name finished workers on the work line ([2bbeddb](https://github.com/go7studio/Go7-Workhorse/commit/2bbeddb87c295a7b2366eaf7791c02618ec32707))
* name finished workers on the work line ([2b73055](https://github.com/go7studio/Go7-Workhorse/commit/2b730555721c98a79070d45e6ea727f189ae9163))
* orchestration grades bots strictly and weighs what each model's runs take from a plan ([0f87980](https://github.com/go7studio/Go7-Workhorse/commit/0f879801079b66f31b1f0d8e7e7fd32624e26535))
* orchestration prices each bot's typical run at its list input and output price and favours the cheaper ([2d96dcd](https://github.com/go7studio/Go7-Workhorse/commit/2d96dcda49b93e795bc9602b0eb0bc8b87c3438c))
* orchestration ranks spawns by domain benchmark, and Settings shows it as Bot knowledge ([f44102f](https://github.com/go7studio/Go7-Workhorse/commit/f44102f034ad048ca4318ecbfd54a9d4653ea3c1))
* orchestration reads public leaderboard scores and plan terms, and heads search the desk before staffing ([c5c7c58](https://github.com/go7studio/Go7-Workhorse/commit/c5c7c589f49e6645e8c96c59be05c65f5cce2d2a))
* Quick, Balanced and Deep weigh speed and usage, not only a quality bar ([df3da51](https://github.com/go7studio/Go7-Workhorse/commit/df3da51f412cfdbbc51699059faa414b480c91b9))
* reap the process groups a dead desk left running ([510c1e8](https://github.com/go7studio/Go7-Workhorse/commit/510c1e8f0a9793e6e62d75eb8cf047fe7592417c))
* **routing:** Test only keeps training models off Auto ([fa63a4f](https://github.com/go7studio/Go7-Workhorse/commit/fa63a4f4443eb68f7ac34550289b6f6afe4d4df9))
* **routing:** Test only keeps training models off Auto. ([171b069](https://github.com/go7studio/Go7-Workhorse/commit/171b069cda951401c651cf5c921f713ec572d201))
* **rules:** every chat opens with what it needs and nothing it does not ([#321](https://github.com/go7studio/Go7-Workhorse/issues/321)) ([a596945](https://github.com/go7studio/Go7-Workhorse/commit/a59694589dca1dfeba08560bb4cbd6c017e25b04))
* show this chat spend and a Crew total on the left ([539ef92](https://github.com/go7studio/Go7-Workhorse/commit/539ef92163b42648828acc2a92d15512ba1e5642))
* surface matching skills from natural prompts ([87c0ca4](https://github.com/go7studio/Go7-Workhorse/commit/87c0ca42f58f08c037a6b5b03b023fd7dd411341))
* **transcripts:** finished work leaves the hot state on a clock ([#317](https://github.com/go7studio/Go7-Workhorse/issues/317)) ([d122a24](https://github.com/go7studio/Go7-Workhorse/commit/d122a242d665b40c9a01c43ea3284a8dda83327e))
* typed worker findings, campaign phase gate, and path ownership ([ed6c142](https://github.com/go7studio/Go7-Workhorse/commit/ed6c1429a64c13057a1aa5c3c685e96d106ab321))
* **ui:** a status horse wears its own bot's colour ([#315](https://github.com/go7studio/Go7-Workhorse/issues/315)) ([07cc8da](https://github.com/go7studio/Go7-Workhorse/commit/07cc8da8e1893b197aba7e61855832d872415e67))
* **ui:** one scale for the desk, and one meaning per number ([#319](https://github.com/go7studio/Go7-Workhorse/issues/319)) ([f5752ee](https://github.com/go7studio/Go7-Workhorse/commit/f5752ee8c470aee1103492a65e9fe2cef3226de1))
* Workshop Settings tab, chat spend on the meter, and skill discovery ([05820a0](https://github.com/go7studio/Go7-Workhorse/commit/05820a0059646062b9ea05260e4a2dd01e090134))
* Workshop Settings tab, chat spend on the meter, and skill discovery ([f517f26](https://github.com/go7studio/Go7-Workhorse/commit/f517f26647f1dcdb7b12aee61a176c62851d4d80))
* **workshop:** add-on v0 desk breakout + Spark feed packs ([acb2b22](https://github.com/go7studio/Go7-Workhorse/commit/acb2b22c723884179da70fe61fb79744c7edd16b))
* **workshop:** add-on v0 desk breakout + Spark feed packs ([2580c8e](https://github.com/go7studio/Go7-Workhorse/commit/2580c8e2a84f6c2771af91089b4b5ab981572b82))
* **workshop:** Box monitor Models + Router soak labels ([101e878](https://github.com/go7studio/Go7-Workhorse/commit/101e878771b7955466695ef03465eca90c0ce514))
* **workshop:** Box monitor Models + Router soak labels ([8fc17cd](https://github.com/go7studio/Go7-Workhorse/commit/8fc17cd9d99fb3ab8597f56b3e8d9abbc64837d2))
* **workshop:** desk rail live watch (collapsed strip → expand) ([aee3baf](https://github.com/go7studio/Go7-Workhorse/commit/aee3bafd87fda8afd9a0f402c23dcf788774a86a))
* **workshop:** desk rail live watch (RAIL.md) ([d85b4b2](https://github.com/go7studio/Go7-Workhorse/commit/d85b4b25e5752fbd4680eeb975021d130450e896))
* **workshop:** first-party catalog with pin verify and digest Install ([5782785](https://github.com/go7studio/Go7-Workhorse/commit/57827854012992a14ffae9c70cdb9ac284147513))
* **workshop:** gallery widget + media create via Local Compute ([ee1346e](https://github.com/go7studio/Go7-Workhorse/commit/ee1346ede8707a852e9de7c1eb1f212d351c43d3))
* **workshop:** host + installed packs — the DGX box leaves the app ([02dde34](https://github.com/go7studio/Go7-Workhorse/commit/02dde34197a672c5871e6ec6b4434b5f7d7a95bb))
* **workshop:** rail Manage sheet as Workshop home ([#261](https://github.com/go7studio/Go7-Workhorse/issues/261)) ([b3b783d](https://github.com/go7studio/Go7-Workhorse/commit/b3b783d3b9c9810ba19076e8addd86d8f02b65e9))
* **workshop:** rail paint — ring gauge, module stack, tokened hairlines ([39f8e33](https://github.com/go7studio/Go7-Workhorse/commit/39f8e33f26a51ae327e6e118c20d547a31a2a2e8))
* **workshop:** Spark media gallery + Local Compute create ([13a54c1](https://github.com/go7studio/Go7-Workhorse/commit/13a54c1ba84d187ff3c3651e6c285b7497ec5044))
* **workshop:** Workshop Catalog — pin verify + digest Install ([fc94690](https://github.com/go7studio/Go7-Workhorse/commit/fc946906b4b196bc684746dfebf5c23f9f8b8370))
* **worktrees:** a tree goes only when it holds nothing unsaved ([#320](https://github.com/go7studio/Go7-Workhorse/issues/320)) ([16f527c](https://github.com/go7studio/Go7-Workhorse/commit/16f527cc85b7bdce9bdc7325fb062235526c2dbf))


### Bug Fixes

* /model grok-bot no longer launches the Grok CLI ([560fb6c](https://github.com/go7studio/Go7-Workhorse/commit/560fb6cdb76113e3aba6bc04d31ad114de10defc))
* a build from a shallow clone or source archive is not refused ([b843364](https://github.com/go7studio/Go7-Workhorse/commit/b8433649e67ce74a14cc7a9b6007964824ad6987))
* a change-list base that reads as a git option is refused ([b60e0b3](https://github.com/go7studio/Go7-Workhorse/commit/b60e0b3cafef89ab153c6feeaeb2217547e6e8f6))
* a chat's finished mission stops swallowing its later delegations ([a408646](https://github.com/go7studio/Go7-Workhorse/commit/a40864669042c45946bd9b6d46ecd1b05b7094ea))
* a closed turn must not walk again on trailing thought ([#333](https://github.com/go7studio/Go7-Workhorse/issues/333)) ([a3a82c8](https://github.com/go7studio/Go7-Workhorse/commit/a3a82c800b6eed9ab00b4dc0f1db8947c9c1a639))
* a Cursor chat's setup tide reads its own pool's plan ([c504c48](https://github.com/go7studio/Go7-Workhorse/commit/c504c48d5c8c618c6e73a15fbdaf75eac56fe8a2))
* a Cursor pool's usage drill-in lists only its own models ([ff93af8](https://github.com/go7studio/Go7-Workhorse/commit/ff93af860b38fb5768f423f2d48d813c83a41e44))
* a custom host on plain http lists its models ([de5069d](https://github.com/go7studio/Go7-Workhorse/commit/de5069dfbd8779806a885ae06574a44801e249bb))
* a custom key is never sent to a host a redirect names ([839054b](https://github.com/go7studio/Go7-Workhorse/commit/839054baa20bf6038233b30556b7536c3422f794))
* a custom probe and a stream error redact a key the host quotes back ([147b157](https://github.com/go7studio/Go7-Workhorse/commit/147b15767200acbdfe8b14948a711fbd1aa9560c))
* a custom tool refuses a link that points nowhere ([644c6d3](https://github.com/go7studio/Go7-Workhorse/commit/644c6d3998113c2512d33025790eb25864161445))
* a custom tool the role was not offered is refused, not run ([877474d](https://github.com/go7studio/Go7-Workhorse/commit/877474dde4337119012ce77a373b56d57388ad04))
* a custom turn releases its live handle on every exit ([de9fdc3](https://github.com/go7studio/Go7-Workhorse/commit/de9fdc3970efe02e694362184353d32367e18f5d))
* a dear bot's run cost keeps counting past a cheap baseline, and quick work pays for quality up to 4 ([af938de](https://github.com/go7studio/Go7-Workhorse/commit/af938deef9f5f98effff6e8953724fd49ad76d95))
* a denied tool call no longer marks the whole chat idle ([60430d4](https://github.com/go7studio/Go7-Workhorse/commit/60430d41bc731915f2315a789459c63cf50654c8))
* a desk answer is never sent again through the inbox ([c87fd8e](https://github.com/go7studio/Go7-Workhorse/commit/c87fd8e46870b7f453f75f749bbc030d2652d883))
* a desk fault does not cost the evidence behind it ([d9d45cd](https://github.com/go7studio/Go7-Workhorse/commit/d9d45cdf74398dabc53fbd6875fb128719eef0d1))
* a desk that keeps changing is still saved every ten seconds ([5e639cc](https://github.com/go7studio/Go7-Workhorse/commit/5e639cc24f285cc114b7a49e1db191b66b66ab55))
* a development desk leaves the installed desk's Grok Bot keepalive alone ([6312326](https://github.com/go7studio/Go7-Workhorse/commit/6312326f10bdbbf3761ab0ad6090bb2da7019d65))
* a development desk refuses to install a release ([57c897e](https://github.com/go7studio/Go7-Workhorse/commit/57c897e8053503c9f90451750dad06e945c5847e))
* a file beside the worker folders is not taken for one ([939059e](https://github.com/go7studio/Go7-Workhorse/commit/939059e214b9f8834bda1fee3d81195ece82344c))
* a finished pass is spent, even for a Mission-mode chat ([a9ab70f](https://github.com/go7studio/Go7-Workhorse/commit/a9ab70fdaf6b56224bd79375947460395d83a003))
* a head's brief says to start every slice now, and to queue a dependent one with after ([ae14f57](https://github.com/go7studio/Go7-Workhorse/commit/ae14f574e0e764176480291b7c3c6b89dd6df658))
* a learning purge builds the new database before it touches the old one ([0b9e2bb](https://github.com/go7studio/Go7-Workhorse/commit/0b9e2bbec0dc87f9b8b52accd770d88b4ad29aa6))
* a learning purge no longer sends the compiler back to its first event ([8f3d53a](https://github.com/go7studio/Go7-Workhorse/commit/8f3d53ab33665aec2291b61ab03334a9ee33a0de))
* a learning store that will not open no longer leaves the desk windowless ([08b1a73](https://github.com/go7studio/Go7-Workhorse/commit/08b1a73af9b2ef7f9494567f1160916731a3fa88))
* a Link helper answers every request instead of dying on one ([04972e6](https://github.com/go7studio/Go7-Workhorse/commit/04972e66870dfb5a08e541447e748403abddde28))
* a link to docs.x.ai or grok.com stays a link instead of a broken image ([3d910aa](https://github.com/go7studio/Go7-Workhorse/commit/3d910aa0003179242f1bf83937c30a55b7980697))
* a link whose URL holds parentheses keeps its closing paren ([1bf1c17](https://github.com/go7studio/Go7-Workhorse/commit/1bf1c17a060e62e5f5fbfaaee6aa52134d9e7b05))
* a Mac update copies the new app beside the old one before swapping ([01cb74d](https://github.com/go7studio/Go7-Workhorse/commit/01cb74dd33320a24b151b4fd8381a5a1589e07e0))
* a missing picture no longer stats every Grok session folder ([e7b82f1](https://github.com/go7studio/Go7-Workhorse/commit/e7b82f1046b78ff61c4f7c3ce657ff0a816917c8))
* a picture path on another machine is never stat'ed or fetched ([68de9f4](https://github.com/go7studio/Go7-Workhorse/commit/68de9f40d4e674faca9d36ca20b438cf9014404f))
* a prompt reaches a person only when a person's own setting blocks the work ([6b83934](https://github.com/go7studio/Go7-Workhorse/commit/6b839341ba1531cde37e1e54f87358ea84af8f52))
* a purge or forget during a compile keeps nothing the compile was told ([c408e54](https://github.com/go7studio/Go7-Workhorse/commit/c408e545d42e49affa592db32c13f3c7885e7e9b))
* a relaunch no longer folds a custom bot's chat into its last turn ([3fb0b46](https://github.com/go7studio/Go7-Workhorse/commit/3fb0b46d319bf5a5b13a4858c04cd73640ad7f90))
* a released worker folder goes in one rename, not a killable delete ([5848607](https://github.com/go7studio/Go7-Workhorse/commit/58486075bce15fe015e49ccfeecba5f259df592c))
* a renamed file keeps its new name in the chat's change list ([4a308c5](https://github.com/go7studio/Go7-Workhorse/commit/4a308c5d9e3686c6340e98a55b6e2483980c8fab))
* a reopened vendor session gets the chat's effort and model settings ([4460adb](https://github.com/go7studio/Go7-Workhorse/commit/4460adb214611ebf37372592689f2b69a7b4a384))
* a save is for changes, not for repaints ([#345](https://github.com/go7studio/Go7-Workhorse/issues/345)) ([e872b7b](https://github.com/go7studio/Go7-Workhorse/commit/e872b7b507838135e3b9245f9029adf012b5b0b2))
* a saved anthropic-messages dialect survives a reload ([b30617f](https://github.com/go7studio/Go7-Workhorse/commit/b30617f61b309b7f4a7422c8a300fdd3112c4ea2))
* a state file from a newer Workhorse is kept aside, never written over ([0735561](https://github.com/go7studio/Go7-Workhorse/commit/073556124b9ae0207a06d8e5739854d679a0be31))
* a status list that repeats a label keeps every row ([438fec6](https://github.com/go7studio/Go7-Workhorse/commit/438fec67e48ec670351a16281c945b7ec29e9729))
* a Stop pressed while a vendor starts keeps that prompt from running ([c5bdeb5](https://github.com/go7studio/Go7-Workhorse/commit/c5bdeb52f918d792df11365f331de9ad02b39f71))
* a streaming table rule row no longer freezes the renderer ([8d5942c](https://github.com/go7studio/Go7-Workhorse/commit/8d5942c120b1c07ec742ea34244cf05d67cf061d))
* a typed model is put to the vendor, not assumed accepted ([9276eb7](https://github.com/go7studio/Go7-Workhorse/commit/9276eb7d4239e07f18ca1246a60721e45d867a1b))
* a vendor's stderr is kept to a tail, and its exit denies open asks ([0aec3ca](https://github.com/go7studio/Go7-Workhorse/commit/0aec3ca9828e44455c01d08e66a7a56cdc869588))
* a worker folder ask waits for the one before it however that ended ([09f746b](https://github.com/go7studio/Go7-Workhorse/commit/09f746b62f19403d028c0dc03e1647bcb041e4ff))
* a worker folder from another repository is never handed back ([5a1beac](https://github.com/go7studio/Go7-Workhorse/commit/5a1beaccc6ab8a6a3afd4ffc47d22cf39f80a515))
* a worker folder goes only when its ignored files are shown to be a cache ([2a45d96](https://github.com/go7studio/Go7-Workhorse/commit/2a45d96334be2d61c3301aa40e700e1700cb9c62))
* a worker or auditor names no chat but its own ([55a768e](https://github.com/go7studio/Go7-Workhorse/commit/55a768e09f3a5a60966536b72917073a03c93d0d))
* a worker's earlier steps are never written over by a later offload ([37b897e](https://github.com/go7studio/Go7-Workhorse/commit/37b897ead3deec4ff19ff2e911bef2e79cd7a95b))
* abandon a batch only when the model refused it ([4319b9b](https://github.com/go7studio/Go7-Workhorse/commit/4319b9b3fe651d7e2f341425031f6a5040b24ea8))
* admit only the auditor that saw the work, and stop re-spawning it ([3bcbaa5](https://github.com/go7studio/Go7-Workhorse/commit/3bcbaa52d75cc9a7fdfa417e0325315b582c3a6b))
* Allow on a vendor card grants the vendor that was asked for ([73fecef](https://github.com/go7studio/Go7-Workhorse/commit/73fecef39ea311ff849cd0d98ce81a5e6a17ec37))
* an envelope fault is not the compile payload's fault ([ed65758](https://github.com/go7studio/Go7-Workhorse/commit/ed65758b318ddb55d3588e6e3d19a42e00d72aeb))
* an exposed MCP tool name fits 64 characters ([bcc73dd](https://github.com/go7studio/Go7-Workhorse/commit/bcc73dddb633c6ad20295cb7f503f1c48dd63cbd))
* an inbox ask no longer carries its file id to the desk ([c00b6fd](https://github.com/go7studio/Go7-Workhorse/commit/c00b6fdd51c4495ab4e98f6ea4d39f19a8488433))
* an inbox request dies with its asker, and a quit desk reads offline ([1887da8](https://github.com/go7studio/Go7-Workhorse/commit/1887da80ed7aa45d94cdaff6845e7f2d499970c2))
* an MCP permission card shows the call's arguments ([5a37f28](https://github.com/go7studio/Go7-Workhorse/commit/5a37f280aeff2351e6dddc5c3f0c68391301f829))
* an offloaded picture still resizes, and one dead blob no longer ends a chat ([e90aef6](https://github.com/go7studio/Go7-Workhorse/commit/e90aef6950c48e7a00016b5a55d9242c43e6a8a3))
* an old terminal shell's exit no longer ends the one that replaced it ([226024a](https://github.com/go7studio/Go7-Workhorse/commit/226024ae366ac70353a5f9c2eff355d08fa38f3d))
* an orchestrator checks the work before it reports, can queue a slice after another, and a long brief is not deep work ([f68dc10](https://github.com/go7studio/Go7-Workhorse/commit/f68dc10ae5dfc17e9711e87e314402f9f0c96cd1))
* an orchestrator reports who ran each slice, keeps its thinking between tool rounds, and names a slice's domain ([f45d743](https://github.com/go7studio/Go7-Workhorse/commit/f45d743ba3f7c575839b0950b80c9ad0b2b5037c))
* an unsupported ACP request is answered with an error and no result ([f8c6b75](https://github.com/go7studio/Go7-Workhorse/commit/f8c6b75b154a291e4349219578788cbc0a2fdb86))
* answer a subagent's ordinary permission request too, not just its elevate ([baafce2](https://github.com/go7studio/Go7-Workhorse/commit/baafce2843262bccbc8c7f73b41d5cd6fb35e426))
* ASCII-only Spark collect-delivery.ps1 ([#326](https://github.com/go7studio/Go7-Workhorse/issues/326)) ([807bcd6](https://github.com/go7studio/Go7-Workhorse/commit/807bcd6bb052853dc7e11c8ac3fba250d4bf9928))
* book each worker usage report against the committed run ([05e439d](https://github.com/go7studio/Go7-Workhorse/commit/05e439d35ea68f1068d2a00670a778b179dbdae2))
* bot setup counts a bot as listed only on the same endpoint ([2ff27d0](https://github.com/go7studio/Go7-Workhorse/commit/2ff27d0f1a802deb66edf265f4e3569e5454db8b))
* building a Cursor launch no longer runs the Cursor CLI on the main process ([e2c3202](https://github.com/go7studio/Go7-Workhorse/commit/e2c3202c9af6f78bcd85522eaaa9094bf472120c))
* carry a mission's seat into the passes that continue it ([e2b6036](https://github.com/go7studio/Go7-Workhorse/commit/e2b6036a2ba532535e4f9e26f503f4d9157a2d6e))
* carry a vendor's launch state onto its link, so routing can refuse a vendor that cannot start ([d8e8f00](https://github.com/go7studio/Go7-Workhorse/commit/d8e8f00c74fb252f283f648d5b9edb7b614cfa5f))
* **chat:** restore transcript scroll; Always skips path allowlist (0.6.91) ([acc789d](https://github.com/go7studio/Go7-Workhorse/commit/acc789da1fee8732d559573ba88e0e2e940f1a17))
* **ci:** keep spawn wait bound and roster allowlist ([14ca3e2](https://github.com/go7studio/Go7-Workhorse/commit/14ca3e2a413adc60af3318659e5aa5da4ff6898a))
* **claude-meter:** key the cached plan by the credential that fetched it ([8ee5286](https://github.com/go7studio/Go7-Workhorse/commit/8ee528630d5cf95dbe81e572954c79ccf6fd804b))
* **claude:** a refused desk token falls back to the CLI's own login ([#307](https://github.com/go7studio/Go7-Workhorse/issues/307)) ([e1de5af](https://github.com/go7studio/Go7-Workhorse/commit/e1de5af1c28c8ee6659c5e57df29e5d839c01a7c))
* **claude:** the Mac Desktop key takes the rounds Chromium takes ([#313](https://github.com/go7studio/Go7-Workhorse/issues/313)) ([28a82ab](https://github.com/go7studio/Go7-Workhorse/commit/28a82abc60ebae73a4a49b11d241e384b4c4224f))
* close campaign gate holes ([93ad3f7](https://github.com/go7studio/Go7-Workhorse/commit/93ad3f749c0e9a3903a391666dff431856c98447))
* close the chain by which the desk destroys a person's work ([a8b4d16](https://github.com/go7studio/Go7-Workhorse/commit/a8b4d1662e93e1d6ff8203d13dcdb4b1b72b8c77))
* condense simultaneous usage alerts ([adfacc6](https://github.com/go7studio/Go7-Workhorse/commit/adfacc6bd8690be5d2a539182ea410470e4c76ae))
* condense simultaneous usage alerts ([e375ef4](https://github.com/go7studio/Go7-Workhorse/commit/e375ef446c06e727c488ff1db4a8adceb829a1bb))
* copying a code block keeps its first line's indentation ([44c8521](https://github.com/go7studio/Go7-Workhorse/commit/44c8521804d4cd9074e04ffa23c829ebad6aa6cc))
* custom tool text is cut between characters and decoded whole ([48fdbff](https://github.com/go7studio/Go7-Workhorse/commit/48fdbffd07b1fbaf03439cf02e54f6610e64831d))
* **custom:** a deleted or switched-off custom bot drops its slot everywhere ([bda6f37](https://github.com/go7studio/Go7-Workhorse/commit/bda6f37947ea6dd44b41d504b5582e7fa7a17601))
* default missions reach build in their original folder ([909414b](https://github.com/go7studio/Go7-Workhorse/commit/909414bb7b526db70905157761b74b981bee5105))
* deleting a chat stops and removes everything it spawned ([a365d22](https://github.com/go7studio/Go7-Workhorse/commit/a365d22aa339bbeac301fb0a24a96e6166052e40))
* dgx-spark is an optional add-on, not a shipped desk skill ([#327](https://github.com/go7studio/Go7-Workhorse/issues/327)) ([c895e53](https://github.com/go7studio/Go7-Workhorse/commit/c895e53ea95eba47a5253f55d1fce64604cf3dba))
* do not paint a red the-other-agent card for a nameless failed ask ([#339](https://github.com/go7studio/Go7-Workhorse/issues/339)) ([f7fab5b](https://github.com/go7studio/Go7-Workhorse/commit/f7fab5bb54f68b57155c6384a9696a6ddaeca245))
* drop idle worker CLIs and parse desk state once per Link request ([9e88028](https://github.com/go7studio/Go7-Workhorse/commit/9e880287c538e0bc1e6954b1c0b30b9b0907049a))
* find vendor CLIs off the desk PATH and stop routing to a vendor that cannot start ([e0373d6](https://github.com/go7studio/Go7-Workhorse/commit/e0373d678a83a0284ac161fb36cb2fdc61efcff9))
* follow through on asked chats with agent_status ([#279](https://github.com/go7studio/Go7-Workhorse/issues/279)) ([2076744](https://github.com/go7studio/Go7-Workhorse/commit/2076744eef60f554b9804c4844ab4be77936f0ae))
* full audit — permissions, read-only, Link, files and releases ([9c10f9d](https://github.com/go7studio/Go7-Workhorse/commit/9c10f9d3dd76188e1aabcc56232ef6ef1b0d9af6))
* gallery Open only opens a picture or video of the row's kind ([2e812cf](https://github.com/go7studio/Go7-Workhorse/commit/2e812cff002c16bfee043ae47d78b54c0fbd695c))
* gate concurrent opening waves and release path owners ([74d18cf](https://github.com/go7studio/Go7-Workhorse/commit/74d18cf550d4b65c220ee4767a8b92dda978c934))
* give a finished worker's steps a way back into the chat ([21702f7](https://github.com/go7studio/Go7-Workhorse/commit/21702f72ba4d2568ef51cb60b9c81f5e56f3546c))
* give each ACP permission ask an id no other chat can hold ([dac0db9](https://github.com/go7studio/Go7-Workhorse/commit/dac0db9df3c81e65a441c4c194331eea3a00df27))
* grok-pending skips a request that vanished mid-listing ([5e8e9d9](https://github.com/go7studio/Go7-Workhorse/commit/5e8e9d9ce8f89a59618f7f6b6b3aa224d44da246))
* guard navigation in every window and trust only the app's own index ([841f427](https://github.com/go7studio/Go7-Workhorse/commit/841f42760dc1112b4734c9a0e987f0bd758db573))
* Hermes install writes its entry at the file's own indent ([1ddcb15](https://github.com/go7studio/Go7-Workhorse/commit/1ddcb15dd01d768e6f5ba6e564ad217ff8c97242))
* hide closed nested peer-brief leak in the work fold ([c82b862](https://github.com/go7studio/Go7-Workhorse/commit/c82b86266856f2cd7f6146a2ca3303ba0804a6dd))
* hide closed nested peer-brief leak in the work fold ([c66e5b0](https://github.com/go7studio/Go7-Workhorse/commit/c66e5b0e911a29c2f8f5c07f69f167da6117607b))
* hide usage alerts on project info ([ba5dab3](https://github.com/go7studio/Go7-Workhorse/commit/ba5dab35735a0f2c1cf4122487a9695f453e4811))
* hold the compile budget on every path, not just the scheduled one ([b2a51a1](https://github.com/go7studio/Go7-Workhorse/commit/b2a51a1466a248b2064b36b86b38d99dd286c023))
* idle chats must not keep walking ([#329](https://github.com/go7studio/Go7-Workhorse/issues/329)) ([53696ef](https://github.com/go7studio/Go7-Workhorse/commit/53696ef4634003d9925b9f63343c1e67a6724789))
* install the IPC sender guard before the learning channels ([97dc8d5](https://github.com/go7studio/Go7-Workhorse/commit/97dc8d57287863d45b8c710d14a376cc2302253a))
* install-mac.sh says so when no dmg matches, instead of exiting silently ([bda881d](https://github.com/go7studio/Go7-Workhorse/commit/bda881d47d97f1de7ae75d2f78ad9cc8111c0617))
* judge a permission by the tool's name, not by the words it was handed ([a858478](https://github.com/go7studio/Go7-Workhorse/commit/a858478f2abdc7bd6774da46c28092eea6e20085))
* judge every sed, awk, rg and sort flag that can write or run ([710d1d0](https://github.com/go7studio/Go7-Workhorse/commit/710d1d0b9135be1be2b9ca5a331d588fc34ad059))
* keep loose lists, hide disabled usage, expand subagents, drop watch nags ([c7a422c](https://github.com/go7studio/Go7-Workhorse/commit/c7a422c563b1ed45365056e66a564863712129cc))
* keep mission state explicit across restarts ([ba87edf](https://github.com/go7studio/Go7-Workhorse/commit/ba87edf03975b59900e83594021cffbc660c3fe4))
* keep pictures out of the hot state JSON, verifiably ([0d8c09b](https://github.com/go7studio/Go7-Workhorse/commit/0d8c09b4c9aa279cb3a8b73478f0ee10211706b5))
* keep slice titles off the finished-crew banner ([4c6b7a0](https://github.com/go7studio/Go7-Workhorse/commit/4c6b7a08fff330bd25f3a3d44bdb4cce61a43e7e))
* keep slice titles off the finished-crew banner ([ad286cf](https://github.com/go7studio/Go7-Workhorse/commit/ad286cf1674aa6d744eb742c0270b5d0cb46a3c5))
* kill a vendor's process group, not just its pid ([860a8bc](https://github.com/go7studio/Go7-Workhorse/commit/860a8bc686beba065054044f98affecb24a09102))
* launch Cursor families with valid model slugs ([907b445](https://github.com/go7studio/Go7-Workhorse/commit/907b445343504a274c69e82065eeb84f6075a77b))
* launch Cursor families with valid model slugs ([a5d339e](https://github.com/go7studio/Go7-Workhorse/commit/a5d339e3f07e84339231aa5bffb722457b90d30d))
* learning redaction catches the keys people actually paste ([f52e959](https://github.com/go7studio/Go7-Workhorse/commit/f52e9595fe63dbeb58e4d2c3fba64742e02722eb))
* Link install judges only its own entry for a bearer token ([b311296](https://github.com/go7studio/Go7-Workhorse/commit/b3112961532e6c0c4ce871ecf839746da3b68005))
* **link:** link replies stay small and the CLI never hands back a torn document ([#316](https://github.com/go7studio/Go7-Workhorse/issues/316)) ([cfdb584](https://github.com/go7studio/Go7-Workhorse/commit/cfdb584cef5b0443876070aeeb6c720df66c768d))
* **link:** the bridge token file is owner-only ([#293](https://github.com/go7studio/Go7-Workhorse/issues/293)) ([9eb711e](https://github.com/go7studio/Go7-Workhorse/commit/9eb711e9c0d99cb5d0199b7daf898ddb79a2e255))
* **link:** the peer inbox is read as often as it used to be ([#311](https://github.com/go7studio/Go7-Workhorse/issues/311)) ([daedf0f](https://github.com/go7studio/Go7-Workhorse/commit/daedf0f00ee7f85644f7a492672ef9c69c359007))
* **llms:** a login Claude refused reads Sign in again and offers the button ([edaf62b](https://github.com/go7studio/Go7-Workhorse/commit/edaf62baecff058fd037946a1e567a64554c8947))
* **llms:** the Claude sign-in button completes, and says what it is doing ([ea3c801](https://github.com/go7studio/Go7-Workhorse/commit/ea3c801811612263178be2a434d6c367c4f584a3))
* **llms:** the desk notices a dead Claude login on its own, and remembers it ([53ed706](https://github.com/go7studio/Go7-Workhorse/commit/53ed7061c231bef3e69f839eef3b86a455c11f57))
* make failed chat forks retryable ([36d0530](https://github.com/go7studio/Go7-Workhorse/commit/36d0530ca8def43648f56bf0b08d5477dcf3cb4d))
* make failed chat forks retryable ([f94270d](https://github.com/go7studio/Go7-Workhorse/commit/f94270d5e516a285c4a5c3ff6d10b072263fa478))
* media create sends the template id the gate checked ([0455030](https://github.com/go7studio/Go7-Workhorse/commit/045503015d92eb01b186ec068539a289268eecac))
* **meter:** a stale custom-meter answer cannot overwrite a newer one ([4396578](https://github.com/go7studio/Go7-Workhorse/commit/439657849ce3d56759afdcda807b5a641d85ee6f))
* mission continuations reach build in their original folder ([9fbaf21](https://github.com/go7studio/Go7-Workhorse/commit/9fbaf21f01ce6b978edd5c13c67c359ea3d217da))
* mission follow-ups keep their coordinating brain ([cc0f837](https://github.com/go7studio/Go7-Workhorse/commit/cc0f837f54e96fc0442ea39884099d2192f2130d))
* missions run without a click ([#205](https://github.com/go7studio/Go7-Workhorse/issues/205)) ([7192675](https://github.com/go7studio/Go7-Workhorse/commit/71926752dcd95761d8f519ab4032d532dda3b6a3))
* **missions:** a cancelled run is not a finished one, and its parent hears why ([#302](https://github.com/go7studio/Go7-Workhorse/issues/302)) ([c1f7400](https://github.com/go7studio/Go7-Workhorse/commit/c1f74002398e927358a74c0757b97a72ca67b427))
* **missions:** a pass is earned by finishing it, and the wave is the desk's record ([c9888f7](https://github.com/go7studio/Go7-Workhorse/commit/c9888f76e927f5e15483ec61996ab9d2d5f5f072))
* **missions:** a pass that produced nothing is not a finished pass ([658f9c5](https://github.com/go7studio/Go7-Workhorse/commit/658f9c5841c5d1b483ae0b4a7fbcdd4d91b7a09d))
* moving a chat to another project takes its workers along ([0c4553b](https://github.com/go7studio/Go7-Workhorse/commit/0c4553b70989bca69dc06b2a052bacde02d03cb0))
* nested workers stay working through thinking ([#336](https://github.com/go7studio/Go7-Workhorse/issues/336)) ([6ea186c](https://github.com/go7studio/Go7-Workhorse/commit/6ea186c467ab24aa95ffe2dbdc9669ec7b5c9fcd))
* never seat the plan auditor on Grok Bot ([4f08233](https://github.com/go7studio/Go7-Workhorse/commit/4f08233a5314223becdf52198d16fafd17207919))
* never spawn a worker onto a vendor with no leftover ([cb0231f](https://github.com/go7studio/Go7-Workhorse/commit/cb0231f3210bc8358971eae6e44a71d287acb86e))
* never spawn a worker onto a vendor with no leftover ([687a48a](https://github.com/go7studio/Go7-Workhorse/commit/687a48a464d23d038eddac429959e201031a20c4))
* New chat never takes over or drops a worker ([fbd3a4e](https://github.com/go7studio/Go7-Workhorse/commit/fbd3a4e1f1bfb8c8ce2a909714062e93af455cac))
* npm run try installs the pack it just made for this Mac ([d1d423f](https://github.com/go7studio/Go7-Workhorse/commit/d1d423fc68fd23a5c054a6a464511720bcfa793d))
* offline create_project refuses a state file it cannot read ([dd50ac4](https://github.com/go7studio/Go7-Workhorse/commit/dd50ac434d7d4adc38cbce4603f62b42ee053b9b))
* one state write in flight, the newest snapshot next ([#344](https://github.com/go7studio/Go7-Workhorse/issues/344)) ([796d260](https://github.com/go7studio/Go7-Workhorse/commit/796d260d5e9d6576e7cbb11870e7acbf040974c7))
* only ever launch Cursor with a slug it listed ([4a328d8](https://github.com/go7studio/Go7-Workhorse/commit/4a328d8c953dafd33b2bd1fc2897dd6bb30724ae))
* only ever launch Cursor with a slug it listed ([84e7a06](https://github.com/go7studio/Go7-Workhorse/commit/84e7a065c9e1c7aee19fe8049435b517b3afe287))
* opening workers keep their own reservations ([a0a0956](https://github.com/go7studio/Go7-Workhorse/commit/a0a0956d7fc5849f9b2171b402054c6df68215c9))
* peer inbox files land whole and stay owner-only ([c21e8db](https://github.com/go7studio/Go7-Workhorse/commit/c21e8db5010e75d4a163e41d2d5a345b10def56e))
* **permissions:** a read-only seat runs read-only shell commands, and judges the word the shell builds ([dcd4f3b](https://github.com/go7studio/Go7-Workhorse/commit/dcd4f3b58c428fc312c39a99adc25c436d66d6d8))
* **permissions:** the desk default is the standing permission for system-started work ([e39a71a](https://github.com/go7studio/Go7-Workhorse/commit/e39a71af4d4dcae49d8356abbcf9e42dd252a343))
* **permissions:** workers inherit the parent seat; spawn cannot retune it ([3b4c17d](https://github.com/go7studio/Go7-Workhorse/commit/3b4c17dec097288fda863452f223130ed4e1e001))
* pin the blame boundary, tag the save's tail, and correct the numbers ([3706d15](https://github.com/go7studio/Go7-Workhorse/commit/3706d1546a1c2eb17bdda03b3032ea230ee9b685))
* preserve opening capacity across failed starts ([7ccccfb](https://github.com/go7studio/Go7-Workhorse/commit/7ccccfb05e18c2f5a317437ed1a2bbd7ccbb0554))
* preserve typed worker findings through bounded reports ([c5828c6](https://github.com/go7studio/Go7-Workhorse/commit/c5828c619abb313a206f64cf8391be50e7798d29))
* read the Windows persisted PATH once per half minute, not per child ([d4e8ed0](https://github.com/go7studio/Go7-Workhorse/commit/d4e8ed02b10f0bb35bffaa74ee652a49549575c9))
* recover updated runtimes and quiet project info ([6e1f8eb](https://github.com/go7studio/Go7-Workhorse/commit/6e1f8eb39bb2ffbcace5948e43ad75cf27b8805b))
* recover vendor runtimes after updates ([e0127a2](https://github.com/go7studio/Go7-Workhorse/commit/e0127a2880cd887373e5daba551bbb2208adcb26))
* reject forged campaign build phases ([6e911ba](https://github.com/go7studio/Go7-Workhorse/commit/6e911baed37fdebfae19b4be7bd665755a0bfc7f))
* reopening the window is not a crash, and must not kill live work ([a1abbf2](https://github.com/go7studio/Go7-Workhorse/commit/a1abbf2913dc59fb58243dd5e408a2b6b39b17c7))
* repair worker path ownership ([86fb3c4](https://github.com/go7studio/Go7-Workhorse/commit/86fb3c45abd37e9c89818bb8efc2b64d6eb83308))
* resend to a new model starts a fresh turn at zero ([#338](https://github.com/go7studio/Go7-Workhorse/issues/338)) ([d7ebf43](https://github.com/go7studio/Go7-Workhorse/commit/d7ebf43b9f9a9e4ca5d5c99e4446432c323b4f24))
* resolve the Claude ACP server off the desk directories too, not just the CLI ([c15ee09](https://github.com/go7studio/Go7-Workhorse/commit/c15ee09bcf207070ff81ae0505856bafbd216aa2))
* retire a finished worker once per launch, not once per save ([#343](https://github.com/go7studio/Go7-Workhorse/issues/343)) ([30c7396](https://github.com/go7studio/Go7-Workhorse/commit/30c73962a56380675f5056ca5123dbfdd182663b))
* **roster:** a custom bot lists only its own approved models ([#295](https://github.com/go7studio/Go7-Workhorse/issues/295)) ([ed9b436](https://github.com/go7studio/Go7-Workhorse/commit/ed9b43659913c3e3e61dae08ef67590d39f41fca))
* **routing:** Auto can route ordinary work to a Synthetic bot, and says why ([f9ef6f7](https://github.com/go7studio/Go7-Workhorse/commit/f9ef6f719bde10008f5d5bbe4502e496dcc9e115))
* **routing:** keep Grok Build out of Cursor session rules ([5d2dace](https://github.com/go7studio/Go7-Workhorse/commit/5d2dace00e5f3e03c492d63d5e5d5847140023ec))
* **routing:** pick Grok 4.6 by leftover and keep assigned effort ([801683f](https://github.com/go7studio/Go7-Workhorse/commit/801683f3a49c250c3e766501d00840f8d68caec1))
* **routing:** pick Grok 4.6 by leftover and keep assigned effort ([1c67a1d](https://github.com/go7studio/Go7-Workhorse/commit/1c67a1d324f6ec6f1b15b5f5f9956b836e353e8e))
* **sandbox:** read-only allows gh and git reads ([#300](https://github.com/go7studio/Go7-Workhorse/issues/300)) ([ba27e34](https://github.com/go7studio/Go7-Workhorse/commit/ba27e34e928836ab5979a67d23e3341368bbdbf6))
* say what happened to an interrupted worker's processes ([5c8dfc6](https://github.com/go7studio/Go7-Workhorse/commit/5c8dfc64c40be4d12e07f175b38ff7862899c645))
* ship the 0.6.45 desk polish without a hand version bump ([a77ee5c](https://github.com/go7studio/Go7-Workhorse/commit/a77ee5cab1cb91da0f10eac73fa0aa75c1584862))
* show Codex allowance remaining ([a10764f](https://github.com/go7studio/Go7-Workhorse/commit/a10764ffce48c64ebeefd99b93f49a914f342b89))
* show Cursor CLI install guidance ([5a753d7](https://github.com/go7studio/Go7-Workhorse/commit/5a753d7fb1c2cccee7f545bf896f6520e5b9cc66))
* shrink desk state and stop idle workers holding RAM ([e1abc55](https://github.com/go7studio/Go7-Workhorse/commit/e1abc55d0bfc7feb325b82074cf6bc1b37c06f89))
* skill export stays in its folder, and installs ship the desk's skills ([915de3b](https://github.com/go7studio/Go7-Workhorse/commit/915de3bd5ce9d5fff63362c7fa86967a148bf285))
* spawned workers show the orchestrator seat, not Ask ([#340](https://github.com/go7studio/Go7-Workhorse/issues/340)) ([29a66a6](https://github.com/go7studio/Go7-Workhorse/commit/29a66a603c72a4fc3b46bd0a397adfaae949084a))
* steer redirect, Mission spawn bible, Workshop grant ([#281](https://github.com/go7studio/Go7-Workhorse/issues/281)) ([a4db24b](https://github.com/go7studio/Go7-Workhorse/commit/a4db24b1c298abc9bfc4e1ac434a8cffc2301be0))
* Stop ends the rest of a custom tool batch ([b369b1f](https://github.com/go7studio/Go7-Workhorse/commit/b369b1f826966af7bc9e7ba33dea8c14890220ad))
* stop every process the desk owns with its owner ([be6ac60](https://github.com/go7studio/Go7-Workhorse/commit/be6ac60cbcfda5e289e8272791850850f477c85e))
* Stop on one custom chat leaves other chats' permission cards open ([34c4163](https://github.com/go7studio/Go7-Workhorse/commit/34c4163ce892d89173299883f2071b41b52b65e6))
* stop the learning compiler retrying one input forever ([48fde36](https://github.com/go7studio/Go7-Workhorse/commit/48fde36b1c5815ab486518b4ddc8ba36b7c49853))
* stopping a vendor that already exited no longer signals its old pid ([1f63441](https://github.com/go7studio/Go7-Workhorse/commit/1f63441c2a25640c68384506e83321672b7365fa))
* stopping a worker also stops one waiting on a card ([8c16dbc](https://github.com/go7studio/Go7-Workhorse/commit/8c16dbce6a06f563986c083b85f34f4b4e9a2fc2))
* switching a Cursor chat's model or access stops its running turn ([aa83d1b](https://github.com/go7studio/Go7-Workhorse/commit/aa83d1b215f6c33657d65c6a2437a6389e75de94))
* the Claude usage read gives up on a server that stops answering ([05aa47c](https://github.com/go7studio/Go7-Workhorse/commit/05aa47c7813cd00ef605f6c4b398c8dc0eb1aeff))
* the Cursor login copy is made in a private temp folder ([2026656](https://github.com/go7studio/Go7-Workhorse/commit/2026656de5935d1ea17d0059ac7d27ccc2d9dd81))
* the desk bridge checks the token before it parses anything ([80b3edc](https://github.com/go7studio/Go7-Workhorse/commit/80b3edcf1381d74efd4467d05b439873ae251fa0))
* the desk enforces a worker's runtime limit ([#209](https://github.com/go7studio/Go7-Workhorse/issues/209)) ([878e66e](https://github.com/go7studio/Go7-Workhorse/commit/878e66ed874e2f1de5a96f74a47d786de4d5df58))
* the Grok Bot shim listens on the port its row names ([54be638](https://github.com/go7studio/Go7-Workhorse/commit/54be638991d8a8e55bb5d0966d1e2723e8d9912f))
* the list of rescues resume trusts is flushed before its ref exists ([3734471](https://github.com/go7studio/Go7-Workhorse/commit/3734471bb34917d8aeee500e9fd604e7247201bb))
* the live-run check must cover every host, and a guess must be correctable ([03bd570](https://github.com/go7studio/Go7-Workhorse/commit/03bd57045e6dbbe60da46c2f6d557a375e1b3cb8))
* the liveness probe knocks on the port the shim's own row names ([f3665e5](https://github.com/go7studio/Go7-Workhorse/commit/f3665e50bce724996b59fd44c8ef8c8341af1217))
* the read-only judge reads each word the way the shell hands it over ([55f3a6a](https://github.com/go7studio/Go7-Workhorse/commit/55f3a6a63d977b2c8a7514ed16c9b6682840c01c))
* the release gate runs on Windows, and a mac release must be signed ([20934a2](https://github.com/go7studio/Go7-Workhorse/commit/20934a2950341c2eaf01ce84e6968aa3c4fb1d8a))
* the report join says those are all the workers the wave started ([aa89c3d](https://github.com/go7studio/Go7-Workhorse/commit/aa89c3d69c347be49bb6437513a43814c8560494))
* the resized picture can leave the canvas, and a history turn is never empty ([e31cea7](https://github.com/go7studio/Go7-Workhorse/commit/e31cea72aae61ab65f1fdc51f812520a1faf0d9c))
* the review's file baselines stay bounded and are written on a delay ([9abb2db](https://github.com/go7studio/Go7-Workhorse/commit/9abb2db0b3124ba06252369e66ba836bbdea6ff8))
* the signed desk no longer honours DYLD_* variables ([f373c58](https://github.com/go7studio/Go7-Workhorse/commit/f373c588205215edcc72b0789b16fbc22c96378e))
* the source-checkout update runs npm.cmd through cmd.exe on Windows ([c0d2398](https://github.com/go7studio/Go7-Workhorse/commit/c0d2398c66a3bd0958ebbd2c090cf7eb3b447655))
* the stall recorder blames the right window, and the chain cannot die ([f1e1803](https://github.com/go7studio/Go7-Workhorse/commit/f1e18035fd9bdb335aea9571b362ef9578ef95b4))
* the vendor's answer, not the launch talking to itself ([d9ef876](https://github.com/go7studio/Go7-Workhorse/commit/d9ef876525f97218fc4616c05d333197dfff252a))
* the worker token ceiling counts what a worker actually spends ([7d437d0](https://github.com/go7studio/Go7-Workhorse/commit/7d437d0c9907bae96ae6fdce3629d4768ab1145a))
* the worker token ceiling counts what a worker actually spends ([3367069](https://github.com/go7studio/Go7-Workhorse/commit/3367069017d880e15a033a1a0f18a787534a3dfe))
* the Workshop breakout no longer runs a second desk ([6aafcc9](https://github.com/go7studio/Go7-Workhorse/commit/6aafcc98517e12469774faac412dec2866e92eaf))
* the worktree sweep must not delete a worker's only copy ([#184](https://github.com/go7studio/Go7-Workhorse/issues/184)) ([8c52290](https://github.com/go7studio/Go7-Workhorse/commit/8c52290dda6cc274686877c2ad7afaed0edb5b6a))
* thinking between tools still counts as working ([#334](https://github.com/go7studio/Go7-Workhorse/issues/334)) ([24a4011](https://github.com/go7studio/Go7-Workhorse/commit/24a401155c5838926ca4699a8ad804c8031eb43b))
* third-party notices list what the installer ships, on any machine ([187af29](https://github.com/go7studio/Go7-Workhorse/commit/187af2911359d5d8c1d93d7236f1864c8c55638d))
* This stretch shows billed in+out, not only the peak cell ([efa8e56](https://github.com/go7studio/Go7-Workhorse/commit/efa8e5695a856a056b21d170c2094fe0c0701588))
* This stretch total still counts today on UTC CI ([f899eed](https://github.com/go7studio/Go7-Workhorse/commit/f899eedb05661c41c582af9ddae767840302d4b0))
* tighten desk density from the live UI walk ([3e59df3](https://github.com/go7studio/Go7-Workhorse/commit/3e59df3f13db94d98c4dc034a48b57986b5e030b))
* tighten desk density from the live UI walk ([ec34645](https://github.com/go7studio/Go7-Workhorse/commit/ec3464500a3c8a78ccb1db20a8908b271d93b90c))
* title vendor chats from user prompts ([ca3fdd0](https://github.com/go7studio/Go7-Workhorse/commit/ca3fdd0c85e2fb2958053fb3ccad480a37dc6d6c))
* token counts and reset times round into the next unit at a boundary ([bf91b5a](https://github.com/go7studio/Go7-Workhorse/commit/bf91b5a56b5442de572411f1e80ae584c8753dea))
* tolerate real worker finding receipts ([5f80415](https://github.com/go7studio/Go7-Workhorse/commit/5f80415c6b2ab453e2ab4f47e9b4525be428aa96))
* two asks for one worker's folder no longer rebuild it at once ([4098f1f](https://github.com/go7studio/Go7-Workhorse/commit/4098f1f654873ed64ab5bdc27d730728e8d11905))
* two chats never share one export file ([3f2fdde](https://github.com/go7studio/Go7-Workhorse/commit/3f2fdde23b2b8d2e4a06740f9d0248b5b3b8e9ac))
* **ui:** a desk at rest paints nothing ([#297](https://github.com/go7studio/Go7-Workhorse/issues/297)) ([9a6e745](https://github.com/go7studio/Go7-Workhorse/commit/9a6e745fd530f5609852c28d747716af02677c12))
* unclosed brackets, stray ask tags and filler runs parse in linear time ([f035b5f](https://github.com/go7studio/Go7-Workhorse/commit/f035b5fa3276312d363a3c67c720eaa1fe4512a0))
* Usage rings show the percent, On marks are circles ([#331](https://github.com/go7studio/Go7-Workhorse/issues/331)) ([01c9a43](https://github.com/go7studio/Go7-Workhorse/commit/01c9a43ebd4dfc513b712b707a6bd51bb20b100a))
* **vendors:** a vendor refusal on the first turn fails the run, never records it completed ([bd7ff9e](https://github.com/go7studio/Go7-Workhorse/commit/bd7ff9e8a59640c0ed91cb208aaa5afee02e682e))
* **vendors:** keep each vendor's login out of every other vendor's process ([6126df4](https://github.com/go7studio/Go7-Workhorse/commit/6126df47246084e36d1e77d4e01c129d61863b37))
* **vendors:** no child the desk starts inherits the desk's environment ([9cca412](https://github.com/go7studio/Go7-Workhorse/commit/9cca41299a9e20d9437501b5ddbb27e24dec73ee))
* verify a picture is on disk before dropping the only copy ([334285f](https://github.com/go7studio/Go7-Workhorse/commit/334285f21e46b4b4f3130dd440a8d6a531b6b2f0))
* week stretch pies sit at 64px, not the column width ([#342](https://github.com/go7studio/Go7-Workhorse/issues/342)) ([d7e08d6](https://github.com/go7studio/Go7-Workhorse/commit/d7e08d6349ea86a8a51baf4c4f4036e97ea05dcd))
* worker folders cut from a bare repository can be let go ([9e80449](https://github.com/go7studio/Go7-Workhorse/commit/9e804497374c89164de5e02ffa913def7a06e847))
* **workshop:** breakout polls liveSettings and workshop:changed ([d3bd409](https://github.com/go7studio/Go7-Workhorse/commit/d3bd4094bcea92f24679f10dcfc003d3ce443719))
* **workshop:** catalog Install skips monorepo siblings and root docs ([09aa950](https://github.com/go7studio/Go7-Workhorse/commit/09aa950f3be3ba28b0c0c6b812b597ec2e5632e7))
* **workshop:** catalog Install skips monorepo siblings and root docs ([3d3cf03](https://github.com/go7studio/Go7-Workhorse/commit/3d3cf03ad3b7aa059a901d02b253056adf15eaad))
* **workshop:** close pack grant/update race before refresh ([8f3f802](https://github.com/go7studio/Go7-Workhorse/commit/8f3f802fde6ac30209351dc94f3d3c91b14be9e5))
* **workshop:** dedupe paintModelsLine helpers ([4f58239](https://github.com/go7studio/Go7-Workhorse/commit/4f58239640c491b0c6027f9d47c97aef507aab8b))
* **workshop:** distinguish empty Local Compute caps on Models ([38603f8](https://github.com/go7studio/Go7-Workhorse/commit/38603f8bde5143a6e34bcd4d9adfde91c9846199))
* **workshop:** don't let sidecar grant clobber live GPU meters ([62d218e](https://github.com/go7studio/Go7-Workhorse/commit/62d218ec648306c1eeb0aea04564e51be9237ddd))
* **workshop:** flush grants before breakout; inherit desk theme ([ed498f3](https://github.com/go7studio/Go7-Workhorse/commit/ed498f3a0c851e2c57d160c4abd5a26fd38631e5))
* **workshop:** LF-normalize catalog seed before pin sha256 ([30128b1](https://github.com/go7studio/Go7-Workhorse/commit/30128b12b7bb10edbdb86deaf82e19ca66ad49f1))
* **workshop:** Models line includes http-502 during train exclusive ([4c1ce48](https://github.com/go7studio/Go7-Workhorse/commit/4c1ce48afd34caf7c570d92633d97fcb6e5ae5ed))
* **workshop:** Models train-exclusive line includes http-502 ([eb8fa50](https://github.com/go7studio/Go7-Workhorse/commit/eb8fa50dc758415f68df153d1e876b8b68795fce))
* **workshop:** Opus catalog SEC — Update Off, yank at Turn-on, archive fence ([d4b3f00](https://github.com/go7studio/Go7-Workhorse/commit/d4b3f001d690d22edc0e409e1f2155dcdfd95458))
* **workshop:** refresh Skills list on turn-off; document optin/revoke ([ac34aee](https://github.com/go7studio/Go7-Workhorse/commit/ac34aeed68822f7432cf42645684743286fbc6d6))
* **workshop:** restore soak Models label to train-exclusive wording ([fb53ec1](https://github.com/go7studio/Go7-Workhorse/commit/fb53ec1b7bb563a3513d2fbc23e48775870eba6f))
* **workshop:** scrub pack-id wording from catalog pin comment ([03bf2e2](https://github.com/go7studio/Go7-Workhorse/commit/03bf2e274dc80a73c1774b3479e21edaab46ab80))
* **workshop:** share identical gateway GETs across packs ([6094d54](https://github.com/go7studio/Go7-Workhorse/commit/6094d5416c85fcde968500d1da31f1c39634c361))
* **workshop:** share identical gateway GETs across packs ([0ac3f39](https://github.com/go7studio/Go7-Workhorse/commit/0ac3f3954bc7264030a65754fd6f0ecbabcbdf9f))
* **workshop:** sidecar grant must not clobber live GPU meters ([27bb6f6](https://github.com/go7studio/Go7-Workhorse/commit/27bb6f60aa291e0a769ac52b9f54c7ebb7fe7b1e))
* **workshop:** silence unused input in host test ([8e50095](https://github.com/go7studio/Go7-Workhorse/commit/8e50095e585b81eaadf98725e9c59f56406f88fd))
* **workshop:** type dedupe share-key fixture as JsonSource ([30d8c9a](https://github.com/go7studio/Go7-Workhorse/commit/30d8c9a15f06e4b33f83e2af71d12e37e9704358))
* **workshop:** type galleryItems limit as number ([abe92fa](https://github.com/go7studio/Go7-Workhorse/commit/abe92fa5ea64b49a09dca7215c3a25a8e4c2f6b9))
* **workshop:** unblock never-test tripped by revoke mention in comment ([6aff430](https://github.com/go7studio/Go7-Workhorse/commit/6aff43013896748532c856f5e7e358a9bbd00b50))
* **workshop:** wrap models strip at spaces, not mid-token ([7cebfa2](https://github.com/go7studio/Go7-Workhorse/commit/7cebfa2507619c9adcf9a56935a38b8fb8dd059d))
* wrap long URLs in the user prompt bubble ([b90d308](https://github.com/go7studio/Go7-Workhorse/commit/b90d3088ccde36a691d7db353cc00b460e3ed5b1))
* wrap long URLs in the user prompt bubble ([598823e](https://github.com/go7studio/Go7-Workhorse/commit/598823e544b88621d3e7b5f36efcb7dcf704f6f6))


### Performance Improvements

* **link:** the Link helper reads through the desk when the desk is up ([#322](https://github.com/go7studio/Go7-Workhorse/issues/322)) ([fc63a28](https://github.com/go7studio/Go7-Workhorse/commit/fc63a2835dec2e47344959d10af997ce5e524e78))
* record main-process stalls, and stop holding the loop for the disk ([503eb58](https://github.com/go7studio/Go7-Workhorse/commit/503eb58be3256598dd975f2ebffa19c03845df78))
* record main-process stalls, and stop holding the loop for the disk ([7ae4a44](https://github.com/go7studio/Go7-Workhorse/commit/7ae4a4429be8e9ae580b5dd5c0708e44ad19f387))

## [0.7.0](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.93...v0.7.0) (2026-09-24)

### Features

* orchestration ranks workers by slice domain fit; stored routing decisions name the domain and score, not a general score

## [0.6.93](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.92...v0.6.93) (2026-09-22)


### Features

* a finished worker says what it left, and Settings shows the folders the desk keeps ([#359](https://github.com/go7studio/Go7-Workhorse/issues/359)) ([c94684f](https://github.com/go7studio/Go7-Workhorse/commit/c94684f0626e3928cc4011972b2ec73e6ca51c34))
* a released worker folder is kept in git before it goes, and resuming brings it back ([#361](https://github.com/go7studio/Go7-Workhorse/issues/361)) ([5c533c6](https://github.com/go7studio/Go7-Workhorse/commit/5c533c684939ce1289ea7c5affd44df6f2f69ef0))

## [0.6.92](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.91...v0.6.92) (2026-09-22)

### Bug Fixes

* **learning:** a completed tool call, a Workhorse Link call included, files no memory; a batch of only completed calls finishes without asking a model, while failed tools, retries (a rate-limited model call included), errors and outcome claims still compile
* **learning:** agent evidence never files intent: an agent-lane brief with an intent-class item in either list is refused

## [0.6.91](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.90...v0.6.91) (2026-09-22)

### Features

* **workers:** Always with Sandbox Off or Workspace skips the path allowlist on write preflight and at completion; Ask, accept-edits, read-only, and strict keep it
* **judge:** Settings → Routing → Judge reports, off by default: each finished mission report's text is scored by TypeSafe's Jev through your Vercel AI Gateway bot, per acceptance criterion, as shown, not shown or unclear; the next pass keeps every criterion, a pass it could not score says so, and it ran nothing and verified nothing ([#353](https://github.com/go7studio/Go7-Workhorse/issues/353)) ([fc8a9d5](https://github.com/go7studio/Go7-Workhorse/commit/fc8a9d58ca3aa77eadfb5ff3e630da245490ae1c))

### Bug Fixes

* **chat:** transcript scroll no longer fights the wheel while streaming; the stack grows inside the flex scrollport so history scrolls and stick-to-bottom still pins on new tokens

## [0.6.90](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.89...v0.6.90) (2026-09-22)

### Features

* **routing:** a pool inside 24 hours of its reset is spent first: an expiry credit of 24 to 48 points stands in for the pace term, and is zero for a stale meter, a spent pool, or one not worth finishing; the decision says "finishing leftover (2h to reset)"
* **usage:** every vendor's plan carries the clock it was read at; a meter older than six hours reads stale, the snapshot says so, and each row carries its hours to reset
* **desk:** meters refresh after a worker settles and on a 15-minute beat while the window is visible

## [0.6.89](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.88...v0.6.89) (2026-09-21)

### Features

* **models:** Grok 4.7 is the Grok Build default; Cursor lists it as grok-4.7-high on the Cursor Models pool
* **workshop:** Installed packs sit under Installed (not On this desk); Turn on no longer stacks another Turn on when a Local Compute host is missing
* **chat:** live transcript stick-to-bottom sizes the stack to the pane

## [0.6.88](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.87...v0.6.88) (2026-09-18)


### Features

* a mission can carry a cost cap and the desk honours it between passes ([#318](https://github.com/go7studio/Go7-Workhorse/issues/318)) ([63ece35](https://github.com/go7studio/Go7-Workhorse/commit/63ece3555aaf06d5135922108ec5e7454ce2977f))
* a model the vendor offers reaches the desk without a release ([9fbea1b](https://github.com/go7studio/Go7-Workhorse/commit/9fbea1b81c8fa1e988214cb6822655f87fc1e37b))
* a project folder in a call wears what its linked chat row wears ([9ccc480](https://github.com/go7studio/Go7-Workhorse/commit/9ccc480ce503f647638198c421ef6ec5e8f299b2))
* add DGX Spark bot, collect /v1/models, ship dgx-spark skill ([#325](https://github.com/go7studio/Go7-Workhorse/issues/325)) ([7e84a31](https://github.com/go7studio/Go7-Workhorse/commit/7e84a31291178ea9cd5e076f242041e0f2feffea))
* add durable local capability plane ([9af01b9](https://github.com/go7studio/Go7-Workhorse/commit/9af01b91529abaf8ff08687eaee4f2598655d88b))
* add persistent debug execution mode ([74c6280](https://github.com/go7studio/Go7-Workhorse/commit/74c62806f1352435c9b30fde1d86da77c0d84a5f))
* add persistent debug execution mode ([036c702](https://github.com/go7studio/Go7-Workhorse/commit/036c7024ee168be1e1fcebe7908ca1ad0a4b8706))
* attach folders, inherit workspace, keep Usage 5h ([#328](https://github.com/go7studio/Go7-Workhorse/issues/328)) ([653e1a0](https://github.com/go7studio/Go7-Workhorse/commit/653e1a07dc598eaaaed27cec7cf19cd2bc8b5729))
* bill Cursor chats from the dashboard ledger join ([a38d46d](https://github.com/go7studio/Go7-Workhorse/commit/a38d46d1073f53686ad23daefd7dd94ed80e55b1))
* Connect Cursor writes Workhorse Link into mcp.json ([c42ab04](https://github.com/go7studio/Go7-Workhorse/commit/c42ab0479d592dbb2d9e00cced58a1ffb59a892b))
* Connect Cursor writes Workhorse Link into mcp.json ([e8b5230](https://github.com/go7studio/Go7-Workhorse/commit/e8b523001530a64f5a61bc99feb327ab82a1c761))
* connect Grok Bot instant chats ([b2033cd](https://github.com/go7studio/Go7-Workhorse/commit/b2033cd56f607818ebcee99e7f7ee875882a2f63))
* continue named workers, spawn picker, project drag, unbounded runs ([004c75b](https://github.com/go7studio/Go7-Workhorse/commit/004c75bf11791125f66654cd848cd93d8f757f86))
* continue named workers, spawn picker, project drag, unbounded runs ([5d1f497](https://github.com/go7studio/Go7-Workhorse/commit/5d1f4974c14e124a12e3d1a322416c8c0deefe0e))
* **custom:** pick, test and route every model a multi-model host serves ([66e788c](https://github.com/go7studio/Go7-Workhorse/commit/66e788c3024a25417dbebb09a8f65c1a6cf0e015))
* decide a delegation's access at the call, not on a card ([43499b7](https://github.com/go7studio/Go7-Workhorse/commit/43499b7e833f7a854cc4669f5d32d81d6881fa17))
* deliver Grok Bot answers that outlive the shim's wait ([#204](https://github.com/go7studio/Go7-Workhorse/issues/204)) ([ad295ba](https://github.com/go7studio/Go7-Workhorse/commit/ad295bad3053ecd7ee7cc4bf385a1a94089a8603))
* desk access default paths through inbound CLI and MCP ([9635b6d](https://github.com/go7studio/Go7-Workhorse/commit/9635b6d11f08ecfc9bed1064890f737ed321ba26))
* desk access default paths through inbound CLI and MCP ([dc2f330](https://github.com/go7studio/Go7-Workhorse/commit/dc2f330cb48180ea53b858ae5a6c4a3ab92db18c))
* **desk:** Wait for agents stays Always allow, Grok tasks stay on the chat, crew chip sits left ([#306](https://github.com/go7studio/Go7-Workhorse/issues/306)) ([78af9cd](https://github.com/go7studio/Go7-Workhorse/commit/78af9cd28914f4d2f11bcf7ee15ae6a9b0976535))
* expose scoped MCP tools to local models ([5f05206](https://github.com/go7studio/Go7-Workhorse/commit/5f052064f609da3f6b051ef1dab4b4a2981ef8da))
* gate campaigns and enforce worker paths ([838fb36](https://github.com/go7studio/Go7-Workhorse/commit/838fb3612e2608dce06560fa695d936aacd9dcb3))
* **link:** status and the join report spend; the default chat list stays small ([#296](https://github.com/go7studio/Go7-Workhorse/issues/296)) ([a5c74ac](https://github.com/go7studio/Go7-Workhorse/commit/a5c74ac11d2dd19a897d5f9ed65465624583286c))
* live crew horses, one-at-a-time queue, Cursor Fable spawn ([#291](https://github.com/go7studio/Go7-Workhorse/issues/291)) ([50491a0](https://github.com/go7studio/Go7-Workhorse/commit/50491a086599ede0d8ef676560be33d71970b7af))
* **llms:** a bot you switch off leaves the grid ([#308](https://github.com/go7studio/Go7-Workhorse/issues/308)) ([ffdb948](https://github.com/go7studio/Go7-Workhorse/commit/ffdb94817e7ac8f9ffa127fd941633f632b3e4a0))
* make skills and chat identity feel native ([9b3f0ec](https://github.com/go7studio/Go7-Workhorse/commit/9b3f0ecf236de36c155e5bc460a587c28f7277bb))
* **models:** Fable 5.1 and GPT-6 Astra reach the picker, routing, and Link ([fa76bfd](https://github.com/go7studio/Go7-Workhorse/commit/fa76bfdef9a66bfe1c17ef309577c5b3be755428))
* name finished workers on the work line ([2bbeddb](https://github.com/go7studio/Go7-Workhorse/commit/2bbeddb87c295a7b2366eaf7791c02618ec32707))
* name finished workers on the work line ([2b73055](https://github.com/go7studio/Go7-Workhorse/commit/2b730555721c98a79070d45e6ea727f189ae9163))
* one call shows the whole worker board ([97d0b6d](https://github.com/go7studio/Go7-Workhorse/commit/97d0b6dacd759edf4df7b4bca223a3fb6240751a))
* one call shows the whole worker board ([7fb49f6](https://github.com/go7studio/Go7-Workhorse/commit/7fb49f6937fea2b7c6914e54d54a40293a42169b))
* pin Orchestrate and Mission from the composer + menu ([9a7156a](https://github.com/go7studio/Go7-Workhorse/commit/9a7156a8858169eba3397b75fecc425a876c7c07))
* pin Orchestrate and Mission from the composer + menu ([3aa9f57](https://github.com/go7studio/Go7-Workhorse/commit/3aa9f57c0167a45f1924a1e533f3846fef5f64be))
* reap the process groups a dead desk left running ([510c1e8](https://github.com/go7studio/Go7-Workhorse/commit/510c1e8f0a9793e6e62d75eb8cf047fe7592417c))
* record trustworthy routing evidence ([13b5a10](https://github.com/go7studio/Go7-Workhorse/commit/13b5a10ccb87be00695c04f5c69381cce01b1311))
* **routing:** a bot is local because of its address, not its name ([50f5016](https://github.com/go7studio/Go7-Workhorse/commit/50f501677702b570c6533d8a2fb4bf2a276629a1))
* **routing:** a bot is local because of its address, not its name ([d2ea952](https://github.com/go7studio/Go7-Workhorse/commit/d2ea9521e83c00db8a933570b3fe17dff1cd573d))
* **routing:** Test only keeps training models off Auto ([fa63a4f](https://github.com/go7studio/Go7-Workhorse/commit/fa63a4f4443eb68f7ac34550289b6f6afe4d4df9))
* **routing:** Test only keeps training models off Auto. ([171b069](https://github.com/go7studio/Go7-Workhorse/commit/171b069cda951401c651cf5c921f713ec572d201))
* **rules:** every chat opens with what it needs and nothing it does not ([#321](https://github.com/go7studio/Go7-Workhorse/issues/321)) ([a596945](https://github.com/go7studio/Go7-Workhorse/commit/a59694589dca1dfeba08560bb4cbd6c017e25b04))
* ship authenticated Grok Bot Link and truthful usage ([23c83ac](https://github.com/go7studio/Go7-Workhorse/commit/23c83ac123a08fd75de13574c38e73c17217f2be))
* show this chat spend and a Crew total on the left ([539ef92](https://github.com/go7studio/Go7-Workhorse/commit/539ef92163b42648828acc2a92d15512ba1e5642))
* surface matching skills from natural prompts ([87c0ca4](https://github.com/go7studio/Go7-Workhorse/commit/87c0ca42f58f08c037a6b5b03b023fd7dd411341))
* tell a harness when its worker finished ([8444de3](https://github.com/go7studio/Go7-Workhorse/commit/8444de3a973606eec777a1edc47617263efab6b3))
* tell a harness when its worker finished ([b55bd80](https://github.com/go7studio/Go7-Workhorse/commit/b55bd80afe1ba7649b0b52a458d96bccb3883ec8))
* **transcripts:** finished work leaves the hot state on a clock ([#317](https://github.com/go7studio/Go7-Workhorse/issues/317)) ([d122a24](https://github.com/go7studio/Go7-Workhorse/commit/d122a242d665b40c9a01c43ea3284a8dda83327e))
* typed worker findings, campaign phase gate, and path ownership ([ed6c142](https://github.com/go7studio/Go7-Workhorse/commit/ed6c1429a64c13057a1aa5c3c685e96d106ab321))
* **ui:** a status horse wears its own bot's colour ([#315](https://github.com/go7studio/Go7-Workhorse/issues/315)) ([07cc8da](https://github.com/go7studio/Go7-Workhorse/commit/07cc8da8e1893b197aba7e61855832d872415e67))
* **ui:** one scale for the desk, and one meaning per number ([#319](https://github.com/go7studio/Go7-Workhorse/issues/319)) ([f5752ee](https://github.com/go7studio/Go7-Workhorse/commit/f5752ee8c470aee1103492a65e9fe2cef3226de1))
* Workhorse owns the Grok Bot loopback shim on Mac and Windows ([65055d2](https://github.com/go7studio/Go7-Workhorse/commit/65055d2a23eeb13b76700be6c553bb8ed1aaae08))
* Workshop Settings tab, chat spend on the meter, and skill discovery ([05820a0](https://github.com/go7studio/Go7-Workhorse/commit/05820a0059646062b9ea05260e4a2dd01e090134))
* Workshop Settings tab, chat spend on the meter, and skill discovery ([f517f26](https://github.com/go7studio/Go7-Workhorse/commit/f517f26647f1dcdb7b12aee61a176c62851d4d80))
* **workshop:** add-on v0 desk breakout + Spark feed packs ([acb2b22](https://github.com/go7studio/Go7-Workhorse/commit/acb2b22c723884179da70fe61fb79744c7edd16b))
* **workshop:** add-on v0 desk breakout + Spark feed packs ([2580c8e](https://github.com/go7studio/Go7-Workhorse/commit/2580c8e2a84f6c2771af91089b4b5ab981572b82))
* **workshop:** Box monitor Models + Router soak labels ([101e878](https://github.com/go7studio/Go7-Workhorse/commit/101e878771b7955466695ef03465eca90c0ce514))
* **workshop:** Box monitor Models + Router soak labels ([8fc17cd](https://github.com/go7studio/Go7-Workhorse/commit/8fc17cd9d99fb3ab8597f56b3e8d9abbc64837d2))
* **workshop:** desk rail live watch (collapsed strip → expand) ([aee3baf](https://github.com/go7studio/Go7-Workhorse/commit/aee3bafd87fda8afd9a0f402c23dcf788774a86a))
* **workshop:** desk rail live watch (RAIL.md) ([d85b4b2](https://github.com/go7studio/Go7-Workhorse/commit/d85b4b25e5752fbd4680eeb975021d130450e896))
* **workshop:** first-party catalog with pin verify and digest Install ([5782785](https://github.com/go7studio/Go7-Workhorse/commit/57827854012992a14ffae9c70cdb9ac284147513))
* **workshop:** gallery widget + media create via Local Compute ([ee1346e](https://github.com/go7studio/Go7-Workhorse/commit/ee1346ede8707a852e9de7c1eb1f212d351c43d3))
* **workshop:** host + installed packs — the DGX box leaves the app ([02dde34](https://github.com/go7studio/Go7-Workhorse/commit/02dde34197a672c5871e6ec6b4434b5f7d7a95bb))
* **workshop:** rail Manage sheet as Workshop home ([#261](https://github.com/go7studio/Go7-Workhorse/issues/261)) ([b3b783d](https://github.com/go7studio/Go7-Workhorse/commit/b3b783d3b9c9810ba19076e8addd86d8f02b65e9))
* **workshop:** rail paint — ring gauge, module stack, tokened hairlines ([39f8e33](https://github.com/go7studio/Go7-Workhorse/commit/39f8e33f26a51ae327e6e118c20d547a31a2a2e8))
* **workshop:** Spark media gallery + Local Compute create ([13a54c1](https://github.com/go7studio/Go7-Workhorse/commit/13a54c1ba84d187ff3c3651e6c285b7497ec5044))
* **workshop:** Workshop Catalog — pin verify + digest Install ([fc94690](https://github.com/go7studio/Go7-Workhorse/commit/fc946906b4b196bc684746dfebf5c23f9f8b8370))
* **worktrees:** a tree goes only when it holds nothing unsaved ([#320](https://github.com/go7studio/Go7-Workhorse/issues/320)) ([16f527c](https://github.com/go7studio/Go7-Workhorse/commit/16f527cc85b7bdce9bdc7325fb062235526c2dbf))


### Bug Fixes

* a chat's finished mission stops swallowing its later delegations ([a408646](https://github.com/go7studio/Go7-Workhorse/commit/a40864669042c45946bd9b6d46ecd1b05b7094ea))
* a closed turn must not walk again on trailing thought ([#333](https://github.com/go7studio/Go7-Workhorse/issues/333)) ([a3a82c8](https://github.com/go7studio/Go7-Workhorse/commit/a3a82c800b6eed9ab00b4dc0f1db8947c9c1a639))
* a custom turn releases its live handle on every exit ([de9fdc3](https://github.com/go7studio/Go7-Workhorse/commit/de9fdc3970efe02e694362184353d32367e18f5d))
* a desk fault does not cost the evidence behind it ([d9d45cd](https://github.com/go7studio/Go7-Workhorse/commit/d9d45cdf74398dabc53fbd6875fb128719eef0d1))
* a desk on an isolated profile must not take over the shim keepalive ([1adecc5](https://github.com/go7studio/Go7-Workhorse/commit/1adecc515e20246fe8f2db91531e102bb549a72d))
* a desk on an isolated profile must not take over the shim keepalive ([428ac2d](https://github.com/go7studio/Go7-Workhorse/commit/428ac2d7a304c8217b5825f12864b88e79d9639b))
* a finished pass is spent, even for a Mission-mode chat ([a9ab70f](https://github.com/go7studio/Go7-Workhorse/commit/a9ab70fdaf6b56224bd79375947460395d83a003))
* a host at capacity is asking for a wait, not reporting a failure ([7d5581b](https://github.com/go7studio/Go7-Workhorse/commit/7d5581bacb3922a649ae335501e39b72dd4bb737))
* a host at capacity is asking for a wait, not reporting a failure ([bfb9621](https://github.com/go7studio/Go7-Workhorse/commit/bfb96213462ec6440b249e48f81d0f0999092739))
* a prompt reaches a person only when a person's own setting blocks the work ([6b83934](https://github.com/go7studio/Go7-Workhorse/commit/6b839341ba1531cde37e1e54f87358ea84af8f52))
* a save is for changes, not for repaints ([#345](https://github.com/go7studio/Go7-Workhorse/issues/345)) ([e872b7b](https://github.com/go7studio/Go7-Workhorse/commit/e872b7b507838135e3b9245f9029adf012b5b0b2))
* a typed model is put to the vendor, not assumed accepted ([9276eb7](https://github.com/go7studio/Go7-Workhorse/commit/9276eb7d4239e07f18ca1246a60721e45d867a1b))
* abandon a batch only when the model refused it ([4319b9b](https://github.com/go7studio/Go7-Workhorse/commit/4319b9b3fe651d7e2f341425031f6a5040b24ea8))
* age stale Grok Bot leftover to unknown ([c11cf56](https://github.com/go7studio/Go7-Workhorse/commit/c11cf567d0452ddf38c1f8fe36d155045e98f501))
* an envelope fault is not the compile payload's fault ([ed65758](https://github.com/go7studio/Go7-Workhorse/commit/ed65758b318ddb55d3588e6e3d19a42e00d72aeb))
* an offloaded picture still resizes, and one dead blob no longer ends a chat ([e90aef6](https://github.com/go7studio/Go7-Workhorse/commit/e90aef6950c48e7a00016b5a55d9242c43e6a8a3))
* answer a subagent's ordinary permission request too, not just its elevate ([baafce2](https://github.com/go7studio/Go7-Workhorse/commit/baafce2843262bccbc8c7f73b41d5cd6fb35e426))
* ASCII-only Spark collect-delivery.ps1 ([#326](https://github.com/go7studio/Go7-Workhorse/issues/326)) ([807bcd6](https://github.com/go7studio/Go7-Workhorse/commit/807bcd6bb052853dc7e11c8ac3fba250d4bf9928))
* being smarter is free, paying more for it is not ([e41ba61](https://github.com/go7studio/Go7-Workhorse/commit/e41ba6173ac3154d8741110d28a5f439088a54bc))
* being smarter is free, paying more for it is not ([94595af](https://github.com/go7studio/Go7-Workhorse/commit/94595af417580d325b03dd15ca400f0fddcbc97a))
* book Cursor Composer/API tokens and keep reused worker thinking level ([#148](https://github.com/go7studio/Go7-Workhorse/issues/148)) ([7bbc92d](https://github.com/go7studio/Go7-Workhorse/commit/7bbc92d3469a9b6be44c0c85add88d57db1433a2))
* buffer notifications until the host's framing is known ([af76551](https://github.com/go7studio/Go7-Workhorse/commit/af765518b722871eedd601c6a38eea420b1c8971))
* carry a mission's seat into the passes that continue it ([e2b6036](https://github.com/go7studio/Go7-Workhorse/commit/e2b6036a2ba532535e4f9e26f503f4d9157a2d6e))
* carry a vendor's launch state onto its link, so routing can refuse a vendor that cannot start ([d8e8f00](https://github.com/go7studio/Go7-Workhorse/commit/d8e8f00c74fb252f283f648d5b9edb7b614cfa5f))
* **ci:** keep spawn wait bound and roster allowlist ([14ca3e2](https://github.com/go7studio/Go7-Workhorse/commit/14ca3e2a413adc60af3318659e5aa5da4ff6898a))
* **claude-meter:** key the cached plan by the credential that fetched it ([8ee5286](https://github.com/go7studio/Go7-Workhorse/commit/8ee528630d5cf95dbe81e572954c79ccf6fd804b))
* **claude:** a refused desk token falls back to the CLI's own login ([#307](https://github.com/go7studio/Go7-Workhorse/issues/307)) ([e1de5af](https://github.com/go7studio/Go7-Workhorse/commit/e1de5af1c28c8ee6659c5e57df29e5d839c01a7c))
* **claude:** the Mac Desktop key takes the rounds Chromium takes ([#313](https://github.com/go7studio/Go7-Workhorse/issues/313)) ([28a82ab](https://github.com/go7studio/Go7-Workhorse/commit/28a82abc60ebae73a4a49b11d241e384b4c4224f))
* close campaign gate holes ([93ad3f7](https://github.com/go7studio/Go7-Workhorse/commit/93ad3f749c0e9a3903a391666dff431856c98447))
* close the chain by which the desk destroys a person's work ([a8b4d16](https://github.com/go7studio/Go7-Workhorse/commit/a8b4d1662e93e1d6ff8203d13dcdb4b1b72b8c77))
* collapsing a project hides its worker list ([d832059](https://github.com/go7studio/Go7-Workhorse/commit/d83205998eddaa791f1f703280c6f60dab2752bc))
* collapsing a project hides its worker list ([473b91a](https://github.com/go7studio/Go7-Workhorse/commit/473b91a1e0993b206c29b4f2bc38917cbca376b2))
* condense simultaneous usage alerts ([adfacc6](https://github.com/go7studio/Go7-Workhorse/commit/adfacc6bd8690be5d2a539182ea410470e4c76ae))
* condense simultaneous usage alerts ([e375ef4](https://github.com/go7studio/Go7-Workhorse/commit/e375ef446c06e727c488ff1db4a8adceb829a1bb))
* Cursor-style project folders toggle closed without leaving the chat ([7e7cd8a](https://github.com/go7studio/Go7-Workhorse/commit/7e7cd8ad29725d52fc390dec529116c227e0ca8f))
* **custom:** a deleted or switched-off custom bot drops its slot everywhere ([bda6f37](https://github.com/go7studio/Go7-Workhorse/commit/bda6f37947ea6dd44b41d504b5582e7fa7a17601))
* default missions reach build in their original folder ([909414b](https://github.com/go7studio/Go7-Workhorse/commit/909414bb7b526db70905157761b74b981bee5105))
* dgx-spark is an optional add-on, not a shipped desk skill ([#327](https://github.com/go7studio/Go7-Workhorse/issues/327)) ([c895e53](https://github.com/go7studio/Go7-Workhorse/commit/c895e53ea95eba47a5253f55d1fce64604cf3dba))
* do not paint a red the-other-agent card for a nameless failed ask ([#339](https://github.com/go7studio/Go7-Workhorse/issues/339)) ([f7fab5b](https://github.com/go7studio/Go7-Workhorse/commit/f7fab5bb54f68b57155c6384a9696a6ddaeca245))
* drop idle worker CLIs and parse desk state once per Link request ([9e88028](https://github.com/go7studio/Go7-Workhorse/commit/9e880287c538e0bc1e6954b1c0b30b9b0907049a))
* drop the crew-dot preview card from the sidebar ([baf8c72](https://github.com/go7studio/Go7-Workhorse/commit/baf8c72610021a05de65bf09cee8cb293fc1a22e))
* drop the import the deterministic rewrite left behind ([6f2b913](https://github.com/go7studio/Go7-Workhorse/commit/6f2b913b380f015bebcaf4d13f335220190e44bd))
* drop the loose Chats list under Projects ([40f401a](https://github.com/go7studio/Go7-Workhorse/commit/40f401a3c66b5442ad07c893d49f441a37569b91))
* find vendor CLIs off the desk PATH and stop routing to a vendor that cannot start ([e0373d6](https://github.com/go7studio/Go7-Workhorse/commit/e0373d678a83a0284ac161fb36cb2fdc61efcff9))
* follow through on asked chats with agent_status ([#279](https://github.com/go7studio/Go7-Workhorse/issues/279)) ([2076744](https://github.com/go7studio/Go7-Workhorse/commit/2076744eef60f554b9804c4844ab4be77936f0ae))
* forbidding a bot is not naming it ([0142817](https://github.com/go7studio/Go7-Workhorse/commit/0142817affbf503b9acb2c0cad1adf57d370a925))
* forbidding a bot is not naming it ([63ad34f](https://github.com/go7studio/Go7-Workhorse/commit/63ad34f965a1cbef0620e195197fa1bfc703ebd2))
* gate concurrent opening waves and release path owners ([74d18cf](https://github.com/go7studio/Go7-Workhorse/commit/74d18cf550d4b65c220ee4767a8b92dda978c934))
* give a finished worker's steps a way back into the chat ([21702f7](https://github.com/go7studio/Go7-Workhorse/commit/21702f72ba4d2568ef51cb60b9c81f5e56f3546c))
* Grok 4.6 is ACP Grok, not Grok Bot ([9ef2f08](https://github.com/go7studio/Go7-Workhorse/commit/9ef2f08738489dd29c45873e12e3286e51678adb))
* Grok Bot is a calling harness, not an inherited worker ([a62c81c](https://github.com/go7studio/Go7-Workhorse/commit/a62c81c67e3413fb35c9ac170a2d5c3ae9add564))
* hide closed nested peer-brief leak in the work fold ([c82b862](https://github.com/go7studio/Go7-Workhorse/commit/c82b86266856f2cd7f6146a2ca3303ba0804a6dd))
* hide closed nested peer-brief leak in the work fold ([c66e5b0](https://github.com/go7studio/Go7-Workhorse/commit/c66e5b0e911a29c2f8f5c07f69f167da6117607b))
* hide usage alerts on project info ([ba5dab3](https://github.com/go7studio/Go7-Workhorse/commit/ba5dab35735a0f2c1cf4122487a9695f453e4811))
* hold the compile budget on every path, not just the scheduled one ([b2a51a1](https://github.com/go7studio/Go7-Workhorse/commit/b2a51a1466a248b2064b36b86b38d99dd286c023))
* honor explicit worker model identity ([650c082](https://github.com/go7studio/Go7-Workhorse/commit/650c08277570318938d2d9eb3d2c42950ab73318))
* idle chats must not keep walking ([#329](https://github.com/go7studio/Go7-Workhorse/issues/329)) ([53696ef](https://github.com/go7studio/Go7-Workhorse/commit/53696ef4634003d9925b9f63343c1e67a6724789))
* judge a permission by the tool's name, not by the words it was handed ([a858478](https://github.com/go7studio/Go7-Workhorse/commit/a858478f2abdc7bd6774da46c28092eea6e20085))
* keep cancelled workers, leftover, and generic titles honest ([6c8c199](https://github.com/go7studio/Go7-Workhorse/commit/6c8c1998dcc3a076b192cf0aca826021f8347fd3))
* keep desk saves durable when vault is locked ([06898e7](https://github.com/go7studio/Go7-Workhorse/commit/06898e794a589814d0912eb2bdd384cffffd0a2e))
* keep Grok 4.6 off Grok Bot and idle parents off Failed ([8d05d0d](https://github.com/go7studio/Go7-Workhorse/commit/8d05d0d103dd797611a8d7b91d1cc4cd46eb8720))
* keep Grok Bot instant replies optional ([97cc859](https://github.com/go7studio/Go7-Workhorse/commit/97cc859c46235e10f514075034b7e9993ae02f49))
* keep Grok Bot shim registered across updates ([1a788ca](https://github.com/go7studio/Go7-Workhorse/commit/1a788ca6778f637ab5a51fa138a8096bd9f37425))
* keep Grok Bot shim registered across updates ([f2c5a7c](https://github.com/go7studio/Go7-Workhorse/commit/f2c5a7cb7357c984b5d84778ed8c4fb12efb4d7a))
* keep Grok Bot usage fresh without polling ([963ffc2](https://github.com/go7studio/Go7-Workhorse/commit/963ffc2613b61f5ff83900cb38968547ea1fe06f))
* keep loose lists, hide disabled usage, expand subagents, drop watch nags ([c7a422c](https://github.com/go7studio/Go7-Workhorse/commit/c7a422c563b1ed45365056e66a564863712129cc))
* keep mission state explicit across restarts ([ba87edf](https://github.com/go7studio/Go7-Workhorse/commit/ba87edf03975b59900e83594021cffbc660c3fe4))
* keep model and effort on a running chat instead of Working ([5740e85](https://github.com/go7studio/Go7-Workhorse/commit/5740e8550477b4a314a3e849c1703d09f4392377))
* keep Orchestrate transcripts visible while workers stream ([#145](https://github.com/go7studio/Go7-Workhorse/issues/145)) ([ec6632a](https://github.com/go7studio/Go7-Workhorse/commit/ec6632af4c38c14b3914a2c17a501cb714235201))
* keep permission asks short when Grok titles a command ([#146](https://github.com/go7studio/Go7-Workhorse/issues/146)) ([45a1b19](https://github.com/go7studio/Go7-Workhorse/commit/45a1b19822b2a658175fb23a6c2b4acb9a12208e))
* keep pictures and clones out of the hot state JSON ([28bbf17](https://github.com/go7studio/Go7-Workhorse/commit/28bbf17f55de83e98d211768b77108ae9aeefef3))
* keep pictures out of the hot state JSON, verifiably ([0d8c09b](https://github.com/go7studio/Go7-Workhorse/commit/0d8c09b4c9aa279cb3a8b73478f0ee10211706b5))
* keep slice titles off the finished-crew banner ([4c6b7a0](https://github.com/go7studio/Go7-Workhorse/commit/4c6b7a08fff330bd25f3a3d44bdb4cce61a43e7e))
* keep slice titles off the finished-crew banner ([ad286cf](https://github.com/go7studio/Go7-Workhorse/commit/ad286cf1674aa6d744eb742c0270b5d0cb46a3c5))
* keep the open chat listed when its project folder is closed ([b26a9cd](https://github.com/go7studio/Go7-Workhorse/commit/b26a9cd68262f0ea7cd4412da6bbf4fea578e3ba))
* keep walkthrough media out of the app ([7e0ae17](https://github.com/go7studio/Go7-Workhorse/commit/7e0ae175b00a64df6e71c628e66b43b7936fa1d4))
* keep worker routing identity truthful ([ed66d2f](https://github.com/go7studio/Go7-Workhorse/commit/ed66d2f7f37a65a05b6bc19f958948d8ddd414e1))
* kill a vendor's process group, not just its pid ([860a8bc](https://github.com/go7studio/Go7-Workhorse/commit/860a8bc686beba065054044f98affecb24a09102))
* latch the settled flush, and stop racing fs.watch in a test ([f99a6ab](https://github.com/go7studio/Go7-Workhorse/commit/f99a6ab7f41df109ee35499c11f59911fe4e6755))
* launch Cursor families with valid model slugs ([907b445](https://github.com/go7studio/Go7-Workhorse/commit/907b445343504a274c69e82065eeb84f6075a77b))
* launch Cursor families with valid model slugs ([a5d339e](https://github.com/go7studio/Go7-Workhorse/commit/a5d339e3f07e84339231aa5bffb722457b90d30d))
* lift Changes above a queued prompt so it does not overlap ([8ab377d](https://github.com/go7studio/Go7-Workhorse/commit/8ab377d36287963c2ab81709c446b833417c8e28))
* Link accepts Grok Bot handoff spelling ([351b389](https://github.com/go7studio/Go7-Workhorse/commit/351b389996f54d06e872f04c7d94b5393cec3340))
* **link:** link replies stay small and the CLI never hands back a torn document ([#316](https://github.com/go7studio/Go7-Workhorse/issues/316)) ([cfdb584](https://github.com/go7studio/Go7-Workhorse/commit/cfdb584cef5b0443876070aeeb6c720df66c768d))
* **link:** the bridge token file is owner-only ([#293](https://github.com/go7studio/Go7-Workhorse/issues/293)) ([9eb711e](https://github.com/go7studio/Go7-Workhorse/commit/9eb711e9c0d99cb5d0199b7daf898ddb79a2e255))
* **link:** the peer inbox is read as often as it used to be ([#311](https://github.com/go7studio/Go7-Workhorse/issues/311)) ([daedf0f](https://github.com/go7studio/Go7-Workhorse/commit/daedf0f00ee7f85644f7a492672ef9c69c359007))
* **llms:** a login Claude refused reads Sign in again and offers the button ([edaf62b](https://github.com/go7studio/Go7-Workhorse/commit/edaf62baecff058fd037946a1e567a64554c8947))
* **llms:** the Claude sign-in button completes, and says what it is doing ([ea3c801](https://github.com/go7studio/Go7-Workhorse/commit/ea3c801811612263178be2a434d6c367c4f584a3))
* **llms:** the desk notices a dead Claude login on its own, and remembers it ([53ed706](https://github.com/go7studio/Go7-Workhorse/commit/53ed7061c231bef3e69f839eef3b86a455c11f57))
* make failed chat forks retryable ([36d0530](https://github.com/go7studio/Go7-Workhorse/commit/36d0530ca8def43648f56bf0b08d5477dcf3cb4d))
* make failed chat forks retryable ([f94270d](https://github.com/go7studio/Go7-Workhorse/commit/f94270d5e516a285c4a5c3ff6d10b072263fa478))
* make Grok Bot webhook replies durable ([8465683](https://github.com/go7studio/Go7-Workhorse/commit/8465683aef2b80c881fde95de6ddea6ae2430be2))
* make Grok Bot webhook replies durable ([77c9beb](https://github.com/go7studio/Go7-Workhorse/commit/77c9bebea3ef413de291dc36f310da9e2cd32ccd))
* map Grok Bot weekly leftover into capacity ([7d09b24](https://github.com/go7studio/Go7-Workhorse/commit/7d09b24838240a86c1b4fc5c750f3d78da23438c))
* map Grok Bot weekly leftover into capacity ([ec40970](https://github.com/go7studio/Go7-Workhorse/commit/ec40970c1795648535ab7c09abbde0fe3f3a5fff))
* **meter:** a stale custom-meter answer cannot overwrite a newer one ([4396578](https://github.com/go7studio/Go7-Workhorse/commit/439657849ce3d56759afdcda807b5a641d85ee6f))
* mission continuations reach build in their original folder ([9fbaf21](https://github.com/go7studio/Go7-Workhorse/commit/9fbaf21f01ce6b978edd5c13c67c359ea3d217da))
* mission follow-ups keep their coordinating brain ([cc0f837](https://github.com/go7studio/Go7-Workhorse/commit/cc0f837f54e96fc0442ea39884099d2192f2130d))
* missions run without a click ([#205](https://github.com/go7studio/Go7-Workhorse/issues/205)) ([7192675](https://github.com/go7studio/Go7-Workhorse/commit/71926752dcd95761d8f519ab4032d532dda3b6a3))
* **missions:** a cancelled run is not a finished one, and its parent hears why ([#302](https://github.com/go7studio/Go7-Workhorse/issues/302)) ([c1f7400](https://github.com/go7studio/Go7-Workhorse/commit/c1f74002398e927358a74c0757b97a72ca67b427))
* **missions:** a pass is earned by finishing it, and the wave is the desk's record ([c9888f7](https://github.com/go7studio/Go7-Workhorse/commit/c9888f76e927f5e15483ec61996ab9d2d5f5f072))
* **missions:** a pass that produced nothing is not a finished pass ([658f9c5](https://github.com/go7studio/Go7-Workhorse/commit/658f9c5841c5d1b483ae0b4a7fbcdd4d91b7a09d))
* nested Auto spawn cannot allocate grok-bot ([9f6e23b](https://github.com/go7studio/Go7-Workhorse/commit/9f6e23b8a57cc98cd1784802570680879ba784a3))
* nested workers stay working through thinking ([#336](https://github.com/go7studio/Go7-Workhorse/issues/336)) ([6ea186c](https://github.com/go7studio/Go7-Workhorse/commit/6ea186c467ab24aa95ffe2dbdc9669ec7b5c9fcd))
* never spawn a worker onto a vendor with no leftover ([cb0231f](https://github.com/go7studio/Go7-Workhorse/commit/cb0231f3210bc8358971eae6e44a71d287acb86e))
* never spawn a worker onto a vendor with no leftover ([687a48a](https://github.com/go7studio/Go7-Workhorse/commit/687a48a464d23d038eddac429959e201031a20c4))
* one state write in flight, the newest snapshot next ([#344](https://github.com/go7studio/Go7-Workhorse/issues/344)) ([796d260](https://github.com/go7studio/Go7-Workhorse/commit/796d260d5e9d6576e7cbb11870e7acbf040974c7))
* only ever launch Cursor with a slug it listed ([4a328d8](https://github.com/go7studio/Go7-Workhorse/commit/4a328d8c953dafd33b2bd1fc2897dd6bb30724ae))
* only ever launch Cursor with a slug it listed ([84e7a06](https://github.com/go7studio/Go7-Workhorse/commit/84e7a065c9e1c7aee19fe8049435b517b3afe287))
* open project folder is a tray, chevron on whole-row hover ([ddf8805](https://github.com/go7studio/Go7-Workhorse/commit/ddf88058cc1a67e460f43caf8e3f20317fb623c8))
* opening workers keep their own reservations ([a0a0956](https://github.com/go7studio/Go7-Workhorse/commit/a0a0956d7fc5849f9b2171b402054c6df68215c9))
* **permissions:** a read-only seat runs read-only shell commands, and judges the word the shell builds ([dcd4f3b](https://github.com/go7studio/Go7-Workhorse/commit/dcd4f3b58c428fc312c39a99adc25c436d66d6d8))
* **permissions:** the desk default is the standing permission for system-started work ([e39a71a](https://github.com/go7studio/Go7-Workhorse/commit/e39a71af4d4dcae49d8356abbcf9e42dd252a343))
* **permissions:** workers inherit the parent seat; spawn cannot retune it ([3b4c17d](https://github.com/go7studio/Go7-Workhorse/commit/3b4c17dec097288fda863452f223130ed4e1e001))
* pin the blame boundary, tag the save's tail, and correct the numbers ([3706d15](https://github.com/go7studio/Go7-Workhorse/commit/3706d1546a1c2eb17bdda03b3032ea230ee9b685))
* preserve Grok Bot identity through Link delegation ([9386df6](https://github.com/go7studio/Go7-Workhorse/commit/9386df6d503d50b62c61a0e62f033d906b630ea4))
* preserve opening capacity across failed starts ([7ccccfb](https://github.com/go7studio/Go7-Workhorse/commit/7ccccfb05e18c2f5a317437ed1a2bbd7ccbb0554))
* preserve typed worker findings through bounded reports ([c5828c6](https://github.com/go7studio/Go7-Workhorse/commit/c5828c619abb313a206f64cf8391be50e7798d29))
* project rows show a folder that becomes a chevron on hover ([e6069e5](https://github.com/go7studio/Go7-Workhorse/commit/e6069e59e56afc90d1cd70b0b12a3d8a51ad2261))
* queued prompts stay on Next, not in the transcript ([0387326](https://github.com/go7studio/Go7-Workhorse/commit/0387326984aa03ad23080c260b3616749c657d15))
* queued prompts stay on Next, not in the transcript ([f4efc02](https://github.com/go7studio/Go7-Workhorse/commit/f4efc027e54bf8d08a8b81e607f69ae711ecf3fe))
* read Grok Bot capacity from snapshot ([284cd8e](https://github.com/go7studio/Go7-Workhorse/commit/284cd8ed0ce01b1ceabfc956e68bb6b447a85f99))
* recover updated runtimes and quiet project info ([6e1f8eb](https://github.com/go7studio/Go7-Workhorse/commit/6e1f8eb39bb2ffbcace5948e43ad75cf27b8805b))
* recover vendor runtimes after updates ([e0127a2](https://github.com/go7studio/Go7-Workhorse/commit/e0127a2880cd887373e5daba551bbb2208adcb26))
* reject forged campaign build phases ([6e911ba](https://github.com/go7studio/Go7-Workhorse/commit/6e911baed37fdebfae19b4be7bd665755a0bfc7f))
* remove stale Grok Bot usage snapshots ([0eb6b73](https://github.com/go7studio/Go7-Workhorse/commit/0eb6b737560b5ef4154d1b18cd215126b90266b9))
* reopening the window is not a crash, and must not kill live work ([a1abbf2](https://github.com/go7studio/Go7-Workhorse/commit/a1abbf2913dc59fb58243dd5e408a2b6b39b17c7))
* repair worker path ownership ([86fb3c4](https://github.com/go7studio/Go7-Workhorse/commit/86fb3c45abd37e9c89818bb8efc2b64d6eb83308))
* report only the project folders that are there ([dfd2b32](https://github.com/go7studio/Go7-Workhorse/commit/dfd2b321e132c5da9a38d5553a51b849bce0fc40))
* report only the project folders that are there, and stop naming a private project ([4d36249](https://github.com/go7studio/Go7-Workhorse/commit/4d36249b4d423bdf60757dcd384041da6f1b1f51))
* require a per-install loopback token on the Grok Bot shim ([1dcdc4e](https://github.com/go7studio/Go7-Workhorse/commit/1dcdc4e29a5143c534bb90ed9f23a306da1cc9aa))
* resend to a new model starts a fresh turn at zero ([#338](https://github.com/go7studio/Go7-Workhorse/issues/338)) ([d7ebf43](https://github.com/go7studio/Go7-Workhorse/commit/d7ebf43b9f9a9e4ca5d5c99e4446432c323b4f24))
* resolve the Claude ACP server off the desk directories too, not just the CLI ([c15ee09](https://github.com/go7studio/Go7-Workhorse/commit/c15ee09bcf207070ff81ae0505856bafbd216aa2))
* restore Grok Bot leftover reader ([#144](https://github.com/go7studio/Go7-Workhorse/issues/144)) ([37ece8a](https://github.com/go7studio/Go7-Workhorse/commit/37ece8a73ba6688df64751d3fcad6526418cd9e5))
* retire a finished worker once per launch, not once per save ([#343](https://github.com/go7studio/Go7-Workhorse/issues/343)) ([30c7396](https://github.com/go7studio/Go7-Workhorse/commit/30c73962a56380675f5056ca5123dbfdd182663b))
* **roster:** a custom bot lists only its own approved models ([#295](https://github.com/go7studio/Go7-Workhorse/issues/295)) ([ed9b436](https://github.com/go7studio/Go7-Workhorse/commit/ed9b43659913c3e3e61dae08ef67590d39f41fca))
* **routing:** Auto can route ordinary work to a Synthetic bot, and says why ([f9ef6f7](https://github.com/go7studio/Go7-Workhorse/commit/f9ef6f719bde10008f5d5bbe4502e496dcc9e115))
* **routing:** keep Grok Build out of Cursor session rules ([5d2dace](https://github.com/go7studio/Go7-Workhorse/commit/5d2dace00e5f3e03c492d63d5e5d5847140023ec))
* **routing:** pick Grok 4.6 by leftover and keep assigned effort ([801683f](https://github.com/go7studio/Go7-Workhorse/commit/801683f3a49c250c3e766501d00840f8d68caec1))
* **routing:** pick Grok 4.6 by leftover and keep assigned effort ([1c67a1d](https://github.com/go7studio/Go7-Workhorse/commit/1c67a1d324f6ec6f1b15b5f5f9956b836e353e8e))
* run a chat in a project folder that exists, and name the one that does not ([15041f9](https://github.com/go7studio/Go7-Workhorse/commit/15041f9b22b1c3d117695616c814e45d3949dc3d))
* run a chat in a project folder that exists, and name the one that does not ([1a0bd21](https://github.com/go7studio/Go7-Workhorse/commit/1a0bd21f8c7ba240fd514d937952880e2ca8dcb0))
* **sandbox:** read-only allows gh and git reads ([#300](https://github.com/go7studio/Go7-Workhorse/issues/300)) ([ba27e34](https://github.com/go7studio/Go7-Workhorse/commit/ba27e34e928836ab5979a67d23e3341368bbdbf6))
* say what happened to an interrupted worker's processes ([5c8dfc6](https://github.com/go7studio/Go7-Workhorse/commit/5c8dfc64c40be4d12e07f175b38ff7862899c645))
* separate Grok client from model identity ([dd620c0](https://github.com/go7studio/Go7-Workhorse/commit/dd620c01fa49a1679244ac6ff665e65940920936))
* ship the 0.6.45 desk polish without a hand version bump ([a77ee5c](https://github.com/go7studio/Go7-Workhorse/commit/a77ee5cab1cb91da0f10eac73fa0aa75c1584862))
* show Codex allowance remaining ([a10764f](https://github.com/go7studio/Go7-Workhorse/commit/a10764ffce48c64ebeefd99b93f49a914f342b89))
* show crew status on the vendor dot, not as words ([dd2dd7b](https://github.com/go7studio/Go7-Workhorse/commit/dd2dd7be825ddabf3c91c458eb4f85cc1a7f36b9))
* show Cursor CLI install guidance ([5a753d7](https://github.com/go7studio/Go7-Workhorse/commit/5a753d7fb1c2cccee7f545bf896f6520e5b9cc66))
* show Grok Bot usage snapshot age ([ca4cd76](https://github.com/go7studio/Go7-Workhorse/commit/ca4cd7688dd7f9938c9c52c8f82e2678f556df59))
* show only the project name on sidebar folders ([7d0a1d3](https://github.com/go7studio/Go7-Workhorse/commit/7d0a1d32d1c00177d07d82081d920ff5765cb423))
* show the chevron only while the pointer is on the project row ([36ad1d0](https://github.com/go7studio/Go7-Workhorse/commit/36ad1d07779e0632293a3c3c1a03b0c858728309))
* shrink desk state and stop idle workers holding RAM ([e1abc55](https://github.com/go7studio/Go7-Workhorse/commit/e1abc55d0bfc7feb325b82074cf6bc1b37c06f89))
* spawned workers show the orchestrator seat, not Ask ([#340](https://github.com/go7studio/Go7-Workhorse/issues/340)) ([29a66a6](https://github.com/go7studio/Go7-Workhorse/commit/29a66a603c72a4fc3b46bd0a397adfaae949084a))
* steer redirect, Mission spawn bible, Workshop grant ([#281](https://github.com/go7studio/Go7-Workhorse/issues/281)) ([a4db24b](https://github.com/go7studio/Go7-Workhorse/commit/a4db24b1c298abc9bfc4e1ac434a8cffc2301be0))
* stop every process the desk owns with its owner ([be6ac60](https://github.com/go7studio/Go7-Workhorse/commit/be6ac60cbcfda5e289e8272791850850f477c85e))
* stop stale Grok Bot shim during Mac updates ([7e28d4a](https://github.com/go7studio/Go7-Workhorse/commit/7e28d4ab7d34bcf59b01f302a791630d2461cd63))
* stop the Grok Bot shim before Windows NSIS replace and stamp Windows releases ([#150](https://github.com/go7studio/Go7-Workhorse/issues/150)) ([3f9a082](https://github.com/go7studio/Go7-Workhorse/commit/3f9a08244c932cbc4a5eaa1142fe8c5509ab6c9a))
* stop the learning compiler retrying one input forever ([48fde36](https://github.com/go7studio/Go7-Workhorse/commit/48fde36b1c5815ab486518b4ddc8ba36b7c49853))
* the completion notification stops promising a report it never sent ([907893e](https://github.com/go7studio/Go7-Workhorse/commit/907893e68c6104700ece7449da8b747ba295bf7b))
* the completion notification stops promising a report it never sent ([39eb1fe](https://github.com/go7studio/Go7-Workhorse/commit/39eb1fe7a9ee05a1f226b55f98ac8f4db7457455))
* the desk enforces a worker's runtime limit ([#209](https://github.com/go7studio/Go7-Workhorse/issues/209)) ([878e66e](https://github.com/go7studio/Go7-Workhorse/commit/878e66ed874e2f1de5a96f74a47d786de4d5df58))
* the live-run check must cover every host, and a guess must be correctable ([03bd570](https://github.com/go7studio/Go7-Workhorse/commit/03bd57045e6dbbe60da46c2f6d557a375e1b3cb8))
* the liveness probe knocks on the port the shim's own row names ([f3665e5](https://github.com/go7studio/Go7-Workhorse/commit/f3665e50bce724996b59fd44c8ef8c8341af1217))
* the resized picture can leave the canvas, and a history turn is never empty ([e31cea7](https://github.com/go7studio/Go7-Workhorse/commit/e31cea72aae61ab65f1fdc51f812520a1faf0d9c))
* the stall recorder blames the right window, and the chain cannot die ([f1e1803](https://github.com/go7studio/Go7-Workhorse/commit/f1e18035fd9bdb335aea9571b362ef9578ef95b4))
* the terminal, worktree button and Codex probe pick a live folder too ([d17ee07](https://github.com/go7studio/Go7-Workhorse/commit/d17ee0792215b5b71b9ad09a7eabeaf6727365b4))
* the terminal, worktree button and Codex probe pick a live folder too ([1fe51ee](https://github.com/go7studio/Go7-Workhorse/commit/1fe51ee8ea4811813d1aa623c5fbceb0faa58e68))
* the vendor's answer, not the launch talking to itself ([d9ef876](https://github.com/go7studio/Go7-Workhorse/commit/d9ef876525f97218fc4616c05d333197dfff252a))
* the worker token ceiling counts what a worker actually spends ([7d437d0](https://github.com/go7studio/Go7-Workhorse/commit/7d437d0c9907bae96ae6fdce3629d4768ab1145a))
* the worker token ceiling counts what a worker actually spends ([3367069](https://github.com/go7studio/Go7-Workhorse/commit/3367069017d880e15a033a1a0f18a787534a3dfe))
* the worktree sweep must not delete a worker's only copy ([#184](https://github.com/go7studio/Go7-Workhorse/issues/184)) ([8c52290](https://github.com/go7studio/Go7-Workhorse/commit/8c52290dda6cc274686877c2ad7afaed0edb5b6a))
* thinking between tools still counts as working ([#334](https://github.com/go7studio/Go7-Workhorse/issues/334)) ([24a4011](https://github.com/go7studio/Go7-Workhorse/commit/24a401155c5838926ca4699a8ad804c8031eb43b))
* This stretch shows billed in+out, not only the peak cell ([efa8e56](https://github.com/go7studio/Go7-Workhorse/commit/efa8e5695a856a056b21d170c2094fe0c0701588))
* This stretch total still counts today on UTC CI ([f899eed](https://github.com/go7studio/Go7-Workhorse/commit/f899eedb05661c41c582af9ddae767840302d4b0))
* tighten desk density from the live UI walk ([3e59df3](https://github.com/go7studio/Go7-Workhorse/commit/3e59df3f13db94d98c4dc034a48b57986b5e030b))
* tighten desk density from the live UI walk ([ec34645](https://github.com/go7studio/Go7-Workhorse/commit/ec3464500a3c8a78ccb1db20a8908b271d93b90c))
* title vendor chats from user prompts ([ca3fdd0](https://github.com/go7studio/Go7-Workhorse/commit/ca3fdd0c85e2fb2958053fb3ccad480a37dc6d6c))
* tolerate real worker finding receipts ([5f80415](https://github.com/go7studio/Go7-Workhorse/commit/5f80415c6b2ab453e2ab4f47e9b4525be428aa96))
* **ui:** a desk at rest paints nothing ([#297](https://github.com/go7studio/Go7-Workhorse/issues/297)) ([9a6e745](https://github.com/go7studio/Go7-Workhorse/commit/9a6e745fd530f5609852c28d747716af02677c12))
* Usage rings show the percent, On marks are circles ([#331](https://github.com/go7studio/Go7-Workhorse/issues/331)) ([01c9a43](https://github.com/go7studio/Go7-Workhorse/commit/01c9a43ebd4dfc513b712b707a6bd51bb20b100a))
* **vendors:** a vendor refusal on the first turn fails the run, never records it completed ([bd7ff9e](https://github.com/go7studio/Go7-Workhorse/commit/bd7ff9e8a59640c0ed91cb208aaa5afee02e682e))
* **vendors:** keep each vendor's login out of every other vendor's process ([6126df4](https://github.com/go7studio/Go7-Workhorse/commit/6126df47246084e36d1e77d4e01c129d61863b37))
* **vendors:** no child the desk starts inherits the desk's environment ([9cca412](https://github.com/go7studio/Go7-Workhorse/commit/9cca41299a9e20d9437501b5ddbb27e24dec73ee))
* verify a picture is on disk before dropping the only copy ([334285f](https://github.com/go7studio/Go7-Workhorse/commit/334285f21e46b4b4f3130dd440a8d6a531b6b2f0))
* week stretch pies sit at 64px, not the column width ([#342](https://github.com/go7studio/Go7-Workhorse/issues/342)) ([d7e08d6](https://github.com/go7studio/Go7-Workhorse/commit/d7e08d6349ea86a8a51baf4c4f4036e97ea05dcd))
* **workshop:** breakout polls liveSettings and workshop:changed ([d3bd409](https://github.com/go7studio/Go7-Workhorse/commit/d3bd4094bcea92f24679f10dcfc003d3ce443719))
* **workshop:** catalog Install skips monorepo siblings and root docs ([09aa950](https://github.com/go7studio/Go7-Workhorse/commit/09aa950f3be3ba28b0c0c6b812b597ec2e5632e7))
* **workshop:** catalog Install skips monorepo siblings and root docs ([3d3cf03](https://github.com/go7studio/Go7-Workhorse/commit/3d3cf03ad3b7aa059a901d02b253056adf15eaad))
* **workshop:** close pack grant/update race before refresh ([8f3f802](https://github.com/go7studio/Go7-Workhorse/commit/8f3f802fde6ac30209351dc94f3d3c91b14be9e5))
* **workshop:** dedupe paintModelsLine helpers ([4f58239](https://github.com/go7studio/Go7-Workhorse/commit/4f58239640c491b0c6027f9d47c97aef507aab8b))
* **workshop:** distinguish empty Local Compute caps on Models ([38603f8](https://github.com/go7studio/Go7-Workhorse/commit/38603f8bde5143a6e34bcd4d9adfde91c9846199))
* **workshop:** don't let sidecar grant clobber live GPU meters ([62d218e](https://github.com/go7studio/Go7-Workhorse/commit/62d218ec648306c1eeb0aea04564e51be9237ddd))
* **workshop:** flush grants before breakout; inherit desk theme ([ed498f3](https://github.com/go7studio/Go7-Workhorse/commit/ed498f3a0c851e2c57d160c4abd5a26fd38631e5))
* **workshop:** LF-normalize catalog seed before pin sha256 ([30128b1](https://github.com/go7studio/Go7-Workhorse/commit/30128b12b7bb10edbdb86deaf82e19ca66ad49f1))
* **workshop:** Models line includes http-502 during train exclusive ([4c1ce48](https://github.com/go7studio/Go7-Workhorse/commit/4c1ce48afd34caf7c570d92633d97fcb6e5ae5ed))
* **workshop:** Models train-exclusive line includes http-502 ([eb8fa50](https://github.com/go7studio/Go7-Workhorse/commit/eb8fa50dc758415f68df153d1e876b8b68795fce))
* **workshop:** Opus catalog SEC — Update Off, yank at Turn-on, archive fence ([d4b3f00](https://github.com/go7studio/Go7-Workhorse/commit/d4b3f001d690d22edc0e409e1f2155dcdfd95458))
* **workshop:** refresh Skills list on turn-off; document optin/revoke ([ac34aee](https://github.com/go7studio/Go7-Workhorse/commit/ac34aeed68822f7432cf42645684743286fbc6d6))
* **workshop:** restore soak Models label to train-exclusive wording ([fb53ec1](https://github.com/go7studio/Go7-Workhorse/commit/fb53ec1b7bb563a3513d2fbc23e48775870eba6f))
* **workshop:** scrub pack-id wording from catalog pin comment ([03bf2e2](https://github.com/go7studio/Go7-Workhorse/commit/03bf2e274dc80a73c1774b3479e21edaab46ab80))
* **workshop:** share identical gateway GETs across packs ([6094d54](https://github.com/go7studio/Go7-Workhorse/commit/6094d5416c85fcde968500d1da31f1c39634c361))
* **workshop:** share identical gateway GETs across packs ([0ac3f39](https://github.com/go7studio/Go7-Workhorse/commit/0ac3f3954bc7264030a65754fd6f0ecbabcbdf9f))
* **workshop:** sidecar grant must not clobber live GPU meters ([27bb6f6](https://github.com/go7studio/Go7-Workhorse/commit/27bb6f60aa291e0a769ac52b9f54c7ebb7fe7b1e))
* **workshop:** silence unused input in host test ([8e50095](https://github.com/go7studio/Go7-Workhorse/commit/8e50095e585b81eaadf98725e9c59f56406f88fd))
* **workshop:** type dedupe share-key fixture as JsonSource ([30d8c9a](https://github.com/go7studio/Go7-Workhorse/commit/30d8c9a15f06e4b33f83e2af71d12e37e9704358))
* **workshop:** type galleryItems limit as number ([abe92fa](https://github.com/go7studio/Go7-Workhorse/commit/abe92fa5ea64b49a09dca7215c3a25a8e4c2f6b9))
* **workshop:** unblock never-test tripped by revoke mention in comment ([6aff430](https://github.com/go7studio/Go7-Workhorse/commit/6aff43013896748532c856f5e7e358a9bbd00b50))
* **workshop:** wrap models strip at spaces, not mid-token ([7cebfa2](https://github.com/go7studio/Go7-Workhorse/commit/7cebfa2507619c9adcf9a56935a38b8fb8dd059d))
* wrap long URLs in the user prompt bubble ([b90d308](https://github.com/go7studio/Go7-Workhorse/commit/b90d3088ccde36a691d7db353cc00b460e3ed5b1))
* wrap long URLs in the user prompt bubble ([598823e](https://github.com/go7studio/Go7-Workhorse/commit/598823e544b88621d3e7b5f36efcb7dcf704f6f6))


### Performance Improvements

* **link:** the Link helper reads through the desk when the desk is up ([#322](https://github.com/go7studio/Go7-Workhorse/issues/322)) ([fc63a28](https://github.com/go7studio/Go7-Workhorse/commit/fc63a2835dec2e47344959d10af997ce5e524e78))
* record main-process stalls, and stop holding the loop for the disk ([503eb58](https://github.com/go7studio/Go7-Workhorse/commit/503eb58be3256598dd975f2ebffa19c03845df78))
* record main-process stalls, and stop holding the loop for the disk ([7ae4a44](https://github.com/go7studio/Go7-Workhorse/commit/7ae4a4429be8e9ae580b5dd5c0708e44ad19f387))

## [0.6.87](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.86...v0.6.87) (2026-09-17)

### Bug Fixes

* **desk:** a last Mission status: complete ends the worker even when the diary said Next I'll
* **desk:** Stop closes leftover tools, treats a finished report as completed, and wakes the parent when the wave is done
* **ui:** billed in + out is the Usage total; cached is named last so the line adds up
* **codex:** harvest token_usage_record and keep the request sum when a smaller turn snapshot arrives

## [0.6.86](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.85...v0.6.86) (2026-09-16)

### Bug Fixes

* **desk:** the parent does not say All workers finished while any child is still on the job; a stale banner hides when a new worker starts
* **desk:** steering or stopping a worker before verification is a cancel, not No worker finished · 1 failed
* **ui:** an orchestration parent rests when its own turn ends; workers keep Working on their own rows

## [0.6.85](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.84...v0.6.85) (2026-09-16)

### Bug Fixes

* **desk:** incomplete worker replies continue locally before reporting to the head; stale replies no longer replace the latest result
* **desk:** new chats use this desk's access defaults instead of another app's CLI defaults
* **ui:** chat settings scroll above a tall composer, with a clickable close button

## [0.6.84](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.83...v0.6.84) (2026-09-16)

### Features

* **desk:** strip Grok SearchReplace path glue before path-ownership
* **desk:** sandbox Off skips path-ownership lease denies; workspace and strict still lease

### Bug Fixes

* **desk:** leftover mission prose continues instead of settling complete
* **ui:** work fold says Working while tools are still open

## [0.6.83](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.82...v0.6.83) (2026-09-16)

### Features

* **ui:** fold the 0.6.80 desk UI onto the spend-watch tree: DGX Spark, Mission cost cap, 64px week pies, orchestrator seat on workers
* **eval:** packaged Windows builds guard those release features

### Bug Fixes

* **usage:** leftover rings show the percent; On marks and stretch cells are circles again

## [0.6.82](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.81...v0.6.82) (2026-09-15)

### Features

* **ui:** restore sidebar Horse Status and the Crew tray
* **ui:** each chat row and crew worker wears a tiled mascot in that bot's colour

### Bug Fixes

* **desk:** await-agents does not complete a worker whose agentRun is still running
* **mcp:** spawn caller crewModes is CrewMode[]
* **eval:** config expectedVersion matches the package version

## [0.6.81](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.80...v0.6.81) (2026-09-15)

### Features

* **composer:** Orchestrate and Mission are off by default; the seated bot works solo until + pins a hire mode
* **usage:** chat spend watch on the transcript header and context pop; Usage 5h/Weekly plan window tabs
* **usage:** vendor leftover rings stay plan totals; CPU and bot usage surfaces render without empty-range crashes

## [0.6.80](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.79...v0.6.80) (2026-09-14)


### Bug Fixes

* a save is for changes, not for repaints ([#345](https://github.com/go7studio/Go7-Workhorse/issues/345)) ([e872b7b](https://github.com/go7studio/Go7-Workhorse/commit/e872b7b507838135e3b9245f9029adf012b5b0b2))

## [0.6.79](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.78...v0.6.79) (2026-09-13)


### Bug Fixes

* one state write in flight, the newest snapshot next ([#344](https://github.com/go7studio/Go7-Workhorse/issues/344)) ([796d260](https://github.com/go7studio/Go7-Workhorse/commit/796d260d5e9d6576e7cbb11870e7acbf040974c7))
* retire a finished worker once per launch, not once per save ([#343](https://github.com/go7studio/Go7-Workhorse/issues/343)) ([30c7396](https://github.com/go7studio/Go7-Workhorse/commit/30c73962a56380675f5056ca5123dbfdd182663b))
* spawned workers show the orchestrator seat, not Ask ([#340](https://github.com/go7studio/Go7-Workhorse/issues/340)) ([29a66a6](https://github.com/go7studio/Go7-Workhorse/commit/29a66a603c72a4fc3b46bd0a397adfaae949084a))
* week stretch pies sit at 64px, not the column width ([#342](https://github.com/go7studio/Go7-Workhorse/issues/342)) ([d7e08d6](https://github.com/go7studio/Go7-Workhorse/commit/d7e08d6349ea86a8a51baf4c4f4036e97ea05dcd))

## [0.6.78](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.77...v0.6.78) (2026-09-13)


### Bug Fixes

* do not paint a red the-other-agent card for a nameless failed ask ([#339](https://github.com/go7studio/Go7-Workhorse/issues/339)) ([f7fab5b](https://github.com/go7studio/Go7-Workhorse/commit/f7fab5bb54f68b57155c6384a9696a6ddaeca245))
* nested workers stay working through thinking ([#336](https://github.com/go7studio/Go7-Workhorse/issues/336)) ([6ea186c](https://github.com/go7studio/Go7-Workhorse/commit/6ea186c467ab24aa95ffe2dbdc9669ec7b5c9fcd))
* resend to a new model starts a fresh turn at zero ([#338](https://github.com/go7studio/Go7-Workhorse/issues/338)) ([d7ebf43](https://github.com/go7studio/Go7-Workhorse/commit/d7ebf43b9f9a9e4ca5d5c99e4446432c323b4f24))

## [0.6.77](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.76...v0.6.77) (2026-09-13)


### Bug Fixes

* a closed turn must not walk again on trailing thought ([#333](https://github.com/go7studio/Go7-Workhorse/issues/333)) ([a3a82c8](https://github.com/go7studio/Go7-Workhorse/commit/a3a82c800b6eed9ab00b4dc0f1db8947c9c1a639))
* thinking between tools still counts as working ([#334](https://github.com/go7studio/Go7-Workhorse/issues/334)) ([24a4011](https://github.com/go7studio/Go7-Workhorse/commit/24a401155c5838926ca4699a8ad804c8031eb43b))

## [0.6.76](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.75...v0.6.76) (2026-09-12)


### Bug Fixes

* Usage rings show the percent, On marks are circles ([#331](https://github.com/go7studio/Go7-Workhorse/issues/331)) ([01c9a43](https://github.com/go7studio/Go7-Workhorse/commit/01c9a43ebd4dfc513b712b707a6bd51bb20b100a))

## [0.6.75](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.74...v0.6.75) (2026-09-12)


### Bug Fixes

* idle chats must not keep walking ([#329](https://github.com/go7studio/Go7-Workhorse/issues/329)) ([53696ef](https://github.com/go7studio/Go7-Workhorse/commit/53696ef4634003d9925b9f63343c1e67a6724789))

## [0.6.74](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.73...v0.6.74) (2026-09-12)


### Features

* a mission can carry a cost cap and the desk honours it between passes ([#318](https://github.com/go7studio/Go7-Workhorse/issues/318)) ([63ece35](https://github.com/go7studio/Go7-Workhorse/commit/63ece3555aaf06d5135922108ec5e7454ce2977f))
* add DGX Spark bot, collect /v1/models, ship dgx-spark skill ([#325](https://github.com/go7studio/Go7-Workhorse/issues/325)) ([7e84a31](https://github.com/go7studio/Go7-Workhorse/commit/7e84a31291178ea9cd5e076f242041e0f2feffea))
* attach folders, inherit workspace, keep Usage 5h ([#328](https://github.com/go7studio/Go7-Workhorse/issues/328)) ([653e1a0](https://github.com/go7studio/Go7-Workhorse/commit/653e1a07dc598eaaaed27cec7cf19cd2bc8b5729))
* **rules:** every chat opens with what it needs and nothing it does not ([#321](https://github.com/go7studio/Go7-Workhorse/issues/321)) ([a596945](https://github.com/go7studio/Go7-Workhorse/commit/a59694589dca1dfeba08560bb4cbd6c017e25b04))
* **transcripts:** finished work leaves the hot state on a clock ([#317](https://github.com/go7studio/Go7-Workhorse/issues/317)) ([d122a24](https://github.com/go7studio/Go7-Workhorse/commit/d122a242d665b40c9a01c43ea3284a8dda83327e))
* **ui:** one scale for the desk, and one meaning per number ([#319](https://github.com/go7studio/Go7-Workhorse/issues/319)) ([f5752ee](https://github.com/go7studio/Go7-Workhorse/commit/f5752ee8c470aee1103492a65e9fe2cef3226de1))
* **worktrees:** a tree goes only when it holds nothing unsaved ([#320](https://github.com/go7studio/Go7-Workhorse/issues/320)) ([16f527c](https://github.com/go7studio/Go7-Workhorse/commit/16f527cc85b7bdce9bdc7325fb062235526c2dbf))


### Bug Fixes

* ASCII-only Spark collect-delivery.ps1 ([#326](https://github.com/go7studio/Go7-Workhorse/issues/326)) ([807bcd6](https://github.com/go7studio/Go7-Workhorse/commit/807bcd6bb052853dc7e11c8ac3fba250d4bf9928))
* dgx-spark is an optional add-on, not a shipped desk skill ([#327](https://github.com/go7studio/Go7-Workhorse/issues/327)) ([c895e53](https://github.com/go7studio/Go7-Workhorse/commit/c895e53ea95eba47a5253f55d1fce64604cf3dba))
* **link:** link replies stay small and the CLI never hands back a torn document ([#316](https://github.com/go7studio/Go7-Workhorse/issues/316)) ([cfdb584](https://github.com/go7studio/Go7-Workhorse/commit/cfdb584cef5b0443876070aeeb6c720df66c768d))


### Performance Improvements

* **link:** the Link helper reads through the desk when the desk is up ([#322](https://github.com/go7studio/Go7-Workhorse/issues/322)) ([fc63a28](https://github.com/go7studio/Go7-Workhorse/commit/fc63a2835dec2e47344959d10af997ce5e524e78))

## [0.6.73](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.72...v0.6.73) (2026-09-10)


### Features

* **llms:** a bot you switch off leaves the grid ([#308](https://github.com/go7studio/Go7-Workhorse/issues/308)) ([ffdb948](https://github.com/go7studio/Go7-Workhorse/commit/ffdb94817e7ac8f9ffa127fd941633f632b3e4a0))
* **routing:** Test only keeps training models off Auto ([fa63a4f](https://github.com/go7studio/Go7-Workhorse/commit/fa63a4f4443eb68f7ac34550289b6f6afe4d4df9))
* **routing:** Test only keeps training models off Auto. ([171b069](https://github.com/go7studio/Go7-Workhorse/commit/171b069cda951401c651cf5c921f713ec572d201))
* **ui:** a status horse wears its own bot's colour ([#315](https://github.com/go7studio/Go7-Workhorse/issues/315)) ([07cc8da](https://github.com/go7studio/Go7-Workhorse/commit/07cc8da8e1893b197aba7e61855832d872415e67))


### Bug Fixes

* **claude:** a refused desk token falls back to the CLI's own login ([#307](https://github.com/go7studio/Go7-Workhorse/issues/307)) ([e1de5af](https://github.com/go7studio/Go7-Workhorse/commit/e1de5af1c28c8ee6659c5e57df29e5d839c01a7c))
* **claude:** the Mac Desktop key takes the rounds Chromium takes ([#313](https://github.com/go7studio/Go7-Workhorse/issues/313)) ([28a82ab](https://github.com/go7studio/Go7-Workhorse/commit/28a82abc60ebae73a4a49b11d241e384b4c4224f))
* **link:** the peer inbox is read as often as it used to be ([#311](https://github.com/go7studio/Go7-Workhorse/issues/311)) ([daedf0f](https://github.com/go7studio/Go7-Workhorse/commit/daedf0f00ee7f85644f7a492672ef9c69c359007))

## [0.6.72](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.71...v0.6.72) (2026-09-09)


### Bug Fixes

* **permissions:** workers inherit the parent seat; spawn cannot retune it ([3b4c17d](https://github.com/go7studio/Go7-Workhorse/commit/3b4c17dec097288fda863452f223130ed4e1e001))

## [0.6.71](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.70...v0.6.71) (2026-09-09)


### Features

* **desk:** Wait for agents stays Always allow, Grok tasks stay on the chat, crew chip sits left ([#306](https://github.com/go7studio/Go7-Workhorse/issues/306)) ([78af9cd](https://github.com/go7studio/Go7-Workhorse/commit/78af9cd28914f4d2f11bcf7ee15ae6a9b0976535))
* **link:** status and the join report spend; the default chat list stays small ([#296](https://github.com/go7studio/Go7-Workhorse/issues/296)) ([a5c74ac](https://github.com/go7studio/Go7-Workhorse/commit/a5c74ac11d2dd19a897d5f9ed65465624583286c))


### Bug Fixes

* **link:** the bridge token file is owner-only ([#293](https://github.com/go7studio/Go7-Workhorse/issues/293)) ([9eb711e](https://github.com/go7studio/Go7-Workhorse/commit/9eb711e9c0d99cb5d0199b7daf898ddb79a2e255))
* **missions:** a cancelled run is not a finished one, and its parent hears why ([#302](https://github.com/go7studio/Go7-Workhorse/issues/302)) ([c1f7400](https://github.com/go7studio/Go7-Workhorse/commit/c1f74002398e927358a74c0757b97a72ca67b427))
* **roster:** a custom bot lists only its own approved models ([#295](https://github.com/go7studio/Go7-Workhorse/issues/295)) ([ed9b436](https://github.com/go7studio/Go7-Workhorse/commit/ed9b43659913c3e3e61dae08ef67590d39f41fca))
* **sandbox:** read-only allows gh and git reads ([#300](https://github.com/go7studio/Go7-Workhorse/issues/300)) ([ba27e34](https://github.com/go7studio/Go7-Workhorse/commit/ba27e34e928836ab5979a67d23e3341368bbdbf6))
* **ui:** a desk at rest paints nothing ([#297](https://github.com/go7studio/Go7-Workhorse/issues/297)) ([9a6e745](https://github.com/go7studio/Go7-Workhorse/commit/9a6e745fd530f5609852c28d747716af02677c12))

## [0.6.70](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.69...v0.6.70) (2026-09-08)


### Bug Fixes

* **meter:** a stale custom-meter answer cannot overwrite a newer one ([4396578](https://github.com/go7studio/Go7-Workhorse/commit/439657849ce3d56759afdcda807b5a641d85ee6f))
* **missions:** a pass that produced nothing is not a finished pass ([658f9c5](https://github.com/go7studio/Go7-Workhorse/commit/658f9c5841c5d1b483ae0b4a7fbcdd4d91b7a09d))
* **vendors:** a vendor refusal on the first turn fails the run, never records it completed ([bd7ff9e](https://github.com/go7studio/Go7-Workhorse/commit/bd7ff9e8a59640c0ed91cb208aaa5afee02e682e))

## [0.6.69](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.68...v0.6.69) (2026-09-08)


### Features

* live crew horses, one-at-a-time queue, Cursor Fable spawn ([#291](https://github.com/go7studio/Go7-Workhorse/issues/291)) ([50491a0](https://github.com/go7studio/Go7-Workhorse/commit/50491a086599ede0d8ef676560be33d71970b7af))


### Bug Fixes

* **claude-meter:** key the cached plan by the credential that fetched it ([8ee5286](https://github.com/go7studio/Go7-Workhorse/commit/8ee528630d5cf95dbe81e572954c79ccf6fd804b))
* **llms:** the desk notices a dead Claude login on its own, and remembers it ([53ed706](https://github.com/go7studio/Go7-Workhorse/commit/53ed7061c231bef3e69f839eef3b86a455c11f57))

## [0.6.68](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.67...v0.6.68) (2026-09-07)


### Bug Fixes

* **llms:** the Claude sign-in button completes, and says what it is doing ([ea3c801](https://github.com/go7studio/Go7-Workhorse/commit/ea3c801811612263178be2a434d6c367c4f584a3))

## [0.6.67](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.66...v0.6.67) (2026-09-07)


### Bug Fixes

* steer redirect, Mission spawn bible, Workshop grant ([#281](https://github.com/go7studio/Go7-Workhorse/issues/281)) ([a4db24b](https://github.com/go7studio/Go7-Workhorse/commit/a4db24b1c298abc9bfc4e1ac434a8cffc2301be0))

## [0.6.66](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.65...v0.6.66) (2026-09-07)


### Bug Fixes

* follow through on asked chats with agent_status ([#279](https://github.com/go7studio/Go7-Workhorse/issues/279)) ([2076744](https://github.com/go7studio/Go7-Workhorse/commit/2076744eef60f554b9804c4844ab4be77936f0ae))

## [0.6.65](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.64...v0.6.65) (2026-09-07)


### Features

* **models:** Fable 5.1 and GPT-6 Astra reach the picker, routing, and Link ([fa76bfd](https://github.com/go7studio/Go7-Workhorse/commit/fa76bfdef9a66bfe1c17ef309577c5b3be755428))


### Bug Fixes

* **llms:** a login Claude refused reads Sign in again and offers the button ([edaf62b](https://github.com/go7studio/Go7-Workhorse/commit/edaf62baecff058fd037946a1e567a64554c8947))

## [0.6.64](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.63...v0.6.64) (2026-09-07)


### Features

* show this chat spend and a Crew total on the left ([539ef92](https://github.com/go7studio/Go7-Workhorse/commit/539ef92163b42648828acc2a92d15512ba1e5642))

## [0.6.63](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.62...v0.6.63) (2026-09-07)


### Features

* bill Cursor chats from the dashboard ledger join ([a38d46d](https://github.com/go7studio/Go7-Workhorse/commit/a38d46d1073f53686ad23daefd7dd94ed80e55b1))
* continue named workers, spawn picker, project drag, unbounded runs ([004c75b](https://github.com/go7studio/Go7-Workhorse/commit/004c75bf11791125f66654cd848cd93d8f757f86))
* continue named workers, spawn picker, project drag, unbounded runs ([5d1f497](https://github.com/go7studio/Go7-Workhorse/commit/5d1f4974c14e124a12e3d1a322416c8c0deefe0e))


### Bug Fixes

* **ci:** keep spawn wait bound and roster allowlist ([14ca3e2](https://github.com/go7studio/Go7-Workhorse/commit/14ca3e2a413adc60af3318659e5aa5da4ff6898a))

## [0.6.62](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.61...v0.6.62) (2026-09-06)


### Bug Fixes

* **custom:** a deleted or switched-off custom bot drops its slot everywhere ([bda6f37](https://github.com/go7studio/Go7-Workhorse/commit/bda6f37947ea6dd44b41d504b5582e7fa7a17601))
* keep slice titles off the finished-crew banner ([4c6b7a0](https://github.com/go7studio/Go7-Workhorse/commit/4c6b7a08fff330bd25f3a3d44bdb4cce61a43e7e))
* keep slice titles off the finished-crew banner ([ad286cf](https://github.com/go7studio/Go7-Workhorse/commit/ad286cf1674aa6d744eb742c0270b5d0cb46a3c5))
* **workshop:** catalog Install skips monorepo siblings and root docs ([09aa950](https://github.com/go7studio/Go7-Workhorse/commit/09aa950f3be3ba28b0c0c6b812b597ec2e5632e7))
* **workshop:** catalog Install skips monorepo siblings and root docs ([3d3cf03](https://github.com/go7studio/Go7-Workhorse/commit/3d3cf03ad3b7aa059a901d02b253056adf15eaad))

## [0.6.61](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.60...v0.6.61) (2026-09-06)


### Features

* name finished workers on the work line ([2bbeddb](https://github.com/go7studio/Go7-Workhorse/commit/2bbeddb87c295a7b2366eaf7791c02618ec32707))
* name finished workers on the work line ([2b73055](https://github.com/go7studio/Go7-Workhorse/commit/2b730555721c98a79070d45e6ea727f189ae9163))


### Bug Fixes

* This stretch shows billed in+out, not only the peak cell ([efa8e56](https://github.com/go7studio/Go7-Workhorse/commit/efa8e5695a856a056b21d170c2094fe0c0701588))
* This stretch total still counts today on UTC CI ([f899eed](https://github.com/go7studio/Go7-Workhorse/commit/f899eedb05661c41c582af9ddae767840302d4b0))

## [0.6.60](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.59...v0.6.60) (2026-09-06)


### Features

* **workshop:** first-party catalog with pin verify and digest Install ([5782785](https://github.com/go7studio/Go7-Workhorse/commit/57827854012992a14ffae9c70cdb9ac284147513))
* **workshop:** rail Manage sheet as Workshop home ([#261](https://github.com/go7studio/Go7-Workhorse/issues/261)) ([b3b783d](https://github.com/go7studio/Go7-Workhorse/commit/b3b783d3b9c9810ba19076e8addd86d8f02b65e9))
* **workshop:** Workshop Catalog — pin verify + digest Install ([fc94690](https://github.com/go7studio/Go7-Workhorse/commit/fc946906b4b196bc684746dfebf5c23f9f8b8370))


### Bug Fixes

* **routing:** keep Grok Build out of Cursor session rules ([5d2dace](https://github.com/go7studio/Go7-Workhorse/commit/5d2dace00e5f3e03c492d63d5e5d5847140023ec))
* **routing:** pick Grok 4.6 by leftover and keep assigned effort ([801683f](https://github.com/go7studio/Go7-Workhorse/commit/801683f3a49c250c3e766501d00840f8d68caec1))
* **routing:** pick Grok 4.6 by leftover and keep assigned effort ([1c67a1d](https://github.com/go7studio/Go7-Workhorse/commit/1c67a1d324f6ec6f1b15b5f5f9956b836e353e8e))
* **workshop:** LF-normalize catalog seed before pin sha256 ([30128b1](https://github.com/go7studio/Go7-Workhorse/commit/30128b12b7bb10edbdb86deaf82e19ca66ad49f1))
* **workshop:** Opus catalog SEC — Update Off, yank at Turn-on, archive fence ([d4b3f00](https://github.com/go7studio/Go7-Workhorse/commit/d4b3f001d690d22edc0e409e1f2155dcdfd95458))

## [0.6.59](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.58...v0.6.59) (2026-09-05)


### Bug Fixes

* **permissions:** a read-only seat runs read-only shell commands, and judges the word the shell builds ([dcd4f3b](https://github.com/go7studio/Go7-Workhorse/commit/dcd4f3b58c428fc312c39a99adc25c436d66d6d8))

## [0.6.58](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.57...v0.6.58) (2026-09-05)


### Features

* Workshop Settings tab, chat spend on the meter, and skill discovery ([05820a0](https://github.com/go7studio/Go7-Workhorse/commit/05820a0059646062b9ea05260e4a2dd01e090134))
* Workshop Settings tab, chat spend on the meter, and skill discovery ([f517f26](https://github.com/go7studio/Go7-Workhorse/commit/f517f26647f1dcdb7b12aee61a176c62851d4d80))

## [0.6.57](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.56...v0.6.57) (2026-09-05)


### Features

* **custom:** pick, test and route every model a multi-model host serves ([66e788c](https://github.com/go7studio/Go7-Workhorse/commit/66e788c3024a25417dbebb09a8f65c1a6cf0e015))


### Bug Fixes

* **routing:** Auto can route ordinary work to a Synthetic bot, and says why ([f9ef6f7](https://github.com/go7studio/Go7-Workhorse/commit/f9ef6f719bde10008f5d5bbe4502e496dcc9e115))

## [0.6.56](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.55...v0.6.56) (2026-09-05)


### Features

* **workshop:** gallery widget + media create via Local Compute ([ee1346e](https://github.com/go7studio/Go7-Workhorse/commit/ee1346ede8707a852e9de7c1eb1f212d351c43d3))
* **workshop:** Spark media gallery + Local Compute create ([13a54c1](https://github.com/go7studio/Go7-Workhorse/commit/13a54c1ba84d187ff3c3651e6c285b7497ec5044))


### Bug Fixes

* **missions:** a pass is earned by finishing it, and the wave is the desk's record ([c9888f7](https://github.com/go7studio/Go7-Workhorse/commit/c9888f76e927f5e15483ec61996ab9d2d5f5f072))
* **permissions:** the desk default is the standing permission for system-started work ([e39a71a](https://github.com/go7studio/Go7-Workhorse/commit/e39a71af4d4dcae49d8356abbcf9e42dd252a343))
* **vendors:** keep each vendor's login out of every other vendor's process ([6126df4](https://github.com/go7studio/Go7-Workhorse/commit/6126df47246084e36d1e77d4e01c129d61863b37))
* **workshop:** share identical gateway GETs across packs ([6094d54](https://github.com/go7studio/Go7-Workhorse/commit/6094d5416c85fcde968500d1da31f1c39634c361))
* **workshop:** share identical gateway GETs across packs ([0ac3f39](https://github.com/go7studio/Go7-Workhorse/commit/0ac3f3954bc7264030a65754fd6f0ecbabcbdf9f))
* **workshop:** type dedupe share-key fixture as JsonSource ([30d8c9a](https://github.com/go7studio/Go7-Workhorse/commit/30d8c9a15f06e4b33f83e2af71d12e37e9704358))
* **workshop:** type galleryItems limit as number ([abe92fa](https://github.com/go7studio/Go7-Workhorse/commit/abe92fa5ea64b49a09dca7215c3a25a8e4c2f6b9))

## [0.6.55](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.54...v0.6.55) (2026-09-04)


### Features

* **workshop:** add-on v0 desk breakout + Spark feed packs ([acb2b22](https://github.com/go7studio/Go7-Workhorse/commit/acb2b22c723884179da70fe61fb79744c7edd16b))
* **workshop:** add-on v0 desk breakout + Spark feed packs ([2580c8e](https://github.com/go7studio/Go7-Workhorse/commit/2580c8e2a84f6c2771af91089b4b5ab981572b82))
* **workshop:** Box monitor Models + Router soak labels ([101e878](https://github.com/go7studio/Go7-Workhorse/commit/101e878771b7955466695ef03465eca90c0ce514))
* **workshop:** Box monitor Models + Router soak labels ([8fc17cd](https://github.com/go7studio/Go7-Workhorse/commit/8fc17cd9d99fb3ab8597f56b3e8d9abbc64837d2))
* **workshop:** desk rail live watch (collapsed strip → expand) ([aee3baf](https://github.com/go7studio/Go7-Workhorse/commit/aee3bafd87fda8afd9a0f402c23dcf788774a86a))
* **workshop:** desk rail live watch (RAIL.md) ([d85b4b2](https://github.com/go7studio/Go7-Workhorse/commit/d85b4b25e5752fbd4680eeb975021d130450e896))
* **workshop:** host + installed packs — the DGX box leaves the app ([02dde34](https://github.com/go7studio/Go7-Workhorse/commit/02dde34197a672c5871e6ec6b4434b5f7d7a95bb))
* **workshop:** rail paint — ring gauge, module stack, tokened hairlines ([39f8e33](https://github.com/go7studio/Go7-Workhorse/commit/39f8e33f26a51ae327e6e118c20d547a31a2a2e8))


### Bug Fixes

* **workshop:** breakout polls liveSettings and workshop:changed ([d3bd409](https://github.com/go7studio/Go7-Workhorse/commit/d3bd4094bcea92f24679f10dcfc003d3ce443719))
* **workshop:** close pack grant/update race before refresh ([8f3f802](https://github.com/go7studio/Go7-Workhorse/commit/8f3f802fde6ac30209351dc94f3d3c91b14be9e5))
* **workshop:** dedupe paintModelsLine helpers ([4f58239](https://github.com/go7studio/Go7-Workhorse/commit/4f58239640c491b0c6027f9d47c97aef507aab8b))
* **workshop:** distinguish empty Local Compute caps on Models ([38603f8](https://github.com/go7studio/Go7-Workhorse/commit/38603f8bde5143a6e34bcd4d9adfde91c9846199))
* **workshop:** don't let sidecar grant clobber live GPU meters ([62d218e](https://github.com/go7studio/Go7-Workhorse/commit/62d218ec648306c1eeb0aea04564e51be9237ddd))
* **workshop:** flush grants before breakout; inherit desk theme ([ed498f3](https://github.com/go7studio/Go7-Workhorse/commit/ed498f3a0c851e2c57d160c4abd5a26fd38631e5))
* **workshop:** Models line includes http-502 during train exclusive ([4c1ce48](https://github.com/go7studio/Go7-Workhorse/commit/4c1ce48afd34caf7c570d92633d97fcb6e5ae5ed))
* **workshop:** Models train-exclusive line includes http-502 ([eb8fa50](https://github.com/go7studio/Go7-Workhorse/commit/eb8fa50dc758415f68df153d1e876b8b68795fce))
* **workshop:** refresh Skills list on turn-off; document optin/revoke ([ac34aee](https://github.com/go7studio/Go7-Workhorse/commit/ac34aeed68822f7432cf42645684743286fbc6d6))
* **workshop:** restore soak Models label to train-exclusive wording ([fb53ec1](https://github.com/go7studio/Go7-Workhorse/commit/fb53ec1b7bb563a3513d2fbc23e48775870eba6f))
* **workshop:** sidecar grant must not clobber live GPU meters ([27bb6f6](https://github.com/go7studio/Go7-Workhorse/commit/27bb6f60aa291e0a769ac52b9f54c7ebb7fe7b1e))
* **workshop:** silence unused input in host test ([8e50095](https://github.com/go7studio/Go7-Workhorse/commit/8e50095e585b81eaadf98725e9c59f56406f88fd))
* **workshop:** unblock never-test tripped by revoke mention in comment ([6aff430](https://github.com/go7studio/Go7-Workhorse/commit/6aff43013896748532c856f5e7e358a9bbd00b50))
* **workshop:** wrap models strip at spaces, not mid-token ([7cebfa2](https://github.com/go7studio/Go7-Workhorse/commit/7cebfa2507619c9adcf9a56935a38b8fb8dd059d))
* wrap long URLs in the user prompt bubble ([b90d308](https://github.com/go7studio/Go7-Workhorse/commit/b90d3088ccde36a691d7db353cc00b460e3ed5b1))
* wrap long URLs in the user prompt bubble ([598823e](https://github.com/go7studio/Go7-Workhorse/commit/598823e544b88621d3e7b5f36efcb7dcf704f6f6))

## [0.6.54](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.53...v0.6.54) (2026-09-03)


### Features

* a model the vendor offers reaches the desk without a release ([9fbea1b](https://github.com/go7studio/Go7-Workhorse/commit/9fbea1b81c8fa1e988214cb6822655f87fc1e37b))


### Bug Fixes

* a chat's finished mission stops swallowing its later delegations ([a408646](https://github.com/go7studio/Go7-Workhorse/commit/a40864669042c45946bd9b6d46ecd1b05b7094ea))
* a custom turn releases its live handle on every exit ([de9fdc3](https://github.com/go7studio/Go7-Workhorse/commit/de9fdc3970efe02e694362184353d32367e18f5d))
* a desk fault does not cost the evidence behind it ([d9d45cd](https://github.com/go7studio/Go7-Workhorse/commit/d9d45cdf74398dabc53fbd6875fb128719eef0d1))
* a finished pass is spent, even for a Mission-mode chat ([a9ab70f](https://github.com/go7studio/Go7-Workhorse/commit/a9ab70fdaf6b56224bd79375947460395d83a003))
* a typed model is put to the vendor, not assumed accepted ([9276eb7](https://github.com/go7studio/Go7-Workhorse/commit/9276eb7d4239e07f18ca1246a60721e45d867a1b))
* abandon a batch only when the model refused it ([4319b9b](https://github.com/go7studio/Go7-Workhorse/commit/4319b9b3fe651d7e2f341425031f6a5040b24ea8))
* an envelope fault is not the compile payload's fault ([ed65758](https://github.com/go7studio/Go7-Workhorse/commit/ed65758b318ddb55d3588e6e3d19a42e00d72aeb))
* hold the compile budget on every path, not just the scheduled one ([b2a51a1](https://github.com/go7studio/Go7-Workhorse/commit/b2a51a1466a248b2064b36b86b38d99dd286c023))
* reopening the window is not a crash, and must not kill live work ([a1abbf2](https://github.com/go7studio/Go7-Workhorse/commit/a1abbf2913dc59fb58243dd5e408a2b6b39b17c7))
* stop the learning compiler retrying one input forever ([48fde36](https://github.com/go7studio/Go7-Workhorse/commit/48fde36b1c5815ab486518b4ddc8ba36b7c49853))
* the live-run check must cover every host, and a guess must be correctable ([03bd570](https://github.com/go7studio/Go7-Workhorse/commit/03bd57045e6dbbe60da46c2f6d557a375e1b3cb8))
* the vendor's answer, not the launch talking to itself ([d9ef876](https://github.com/go7studio/Go7-Workhorse/commit/d9ef876525f97218fc4616c05d333197dfff252a))

## [0.6.53](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.52...v0.6.53) (2026-09-02)


### Features

* a project folder in a call wears what its linked chat row wears ([9ccc480](https://github.com/go7studio/Go7-Workhorse/commit/9ccc480ce503f647638198c421ef6ec5e8f299b2))

## [0.6.52](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.51...v0.6.52) (2026-09-02)


### Features

* decide a delegation's access at the call, not on a card ([43499b7](https://github.com/go7studio/Go7-Workhorse/commit/43499b7e833f7a854cc4669f5d32d81d6881fa17))


### Bug Fixes

* answer a subagent's ordinary permission request too, not just its elevate ([baafce2](https://github.com/go7studio/Go7-Workhorse/commit/baafce2843262bccbc8c7f73b41d5cd6fb35e426))
* carry a mission's seat into the passes that continue it ([e2b6036](https://github.com/go7studio/Go7-Workhorse/commit/e2b6036a2ba532535e4f9e26f503f4d9157a2d6e))

## [0.6.51](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.50...v0.6.51) (2026-09-02)


### Features

* reap the process groups a dead desk left running ([510c1e8](https://github.com/go7studio/Go7-Workhorse/commit/510c1e8f0a9793e6e62d75eb8cf047fe7592417c))


### Bug Fixes

* a prompt reaches a person only when a person's own setting blocks the work ([6b83934](https://github.com/go7studio/Go7-Workhorse/commit/6b839341ba1531cde37e1e54f87358ea84af8f52))
* carry a vendor's launch state onto its link, so routing can refuse a vendor that cannot start ([d8e8f00](https://github.com/go7studio/Go7-Workhorse/commit/d8e8f00c74fb252f283f648d5b9edb7b614cfa5f))
* close the chain by which the desk destroys a person's work ([a8b4d16](https://github.com/go7studio/Go7-Workhorse/commit/a8b4d1662e93e1d6ff8203d13dcdb4b1b72b8c77))
* find vendor CLIs off the desk PATH and stop routing to a vendor that cannot start ([e0373d6](https://github.com/go7studio/Go7-Workhorse/commit/e0373d678a83a0284ac161fb36cb2fdc61efcff9))
* give a finished worker's steps a way back into the chat ([21702f7](https://github.com/go7studio/Go7-Workhorse/commit/21702f72ba4d2568ef51cb60b9c81f5e56f3546c))
* judge a permission by the tool's name, not by the words it was handed ([a858478](https://github.com/go7studio/Go7-Workhorse/commit/a858478f2abdc7bd6774da46c28092eea6e20085))
* kill a vendor's process group, not just its pid ([860a8bc](https://github.com/go7studio/Go7-Workhorse/commit/860a8bc686beba065054044f98affecb24a09102))
* resolve the Claude ACP server off the desk directories too, not just the CLI ([c15ee09](https://github.com/go7studio/Go7-Workhorse/commit/c15ee09bcf207070ff81ae0505856bafbd216aa2))
* say what happened to an interrupted worker's processes ([5c8dfc6](https://github.com/go7studio/Go7-Workhorse/commit/5c8dfc64c40be4d12e07f175b38ff7862899c645))
* stop every process the desk owns with its owner ([be6ac60](https://github.com/go7studio/Go7-Workhorse/commit/be6ac60cbcfda5e289e8272791850850f477c85e))
* the liveness probe knocks on the port the shim's own row names ([f3665e5](https://github.com/go7studio/Go7-Workhorse/commit/f3665e50bce724996b59fd44c8ef8c8341af1217))

## [0.6.50](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.49...v0.6.50) (2026-09-01)


### Bug Fixes

* default missions reach build in their original folder ([909414b](https://github.com/go7studio/Go7-Workhorse/commit/909414bb7b526db70905157761b74b981bee5105))
* keep mission state explicit across restarts ([ba87edf](https://github.com/go7studio/Go7-Workhorse/commit/ba87edf03975b59900e83594021cffbc660c3fe4))
* mission continuations reach build in their original folder ([9fbaf21](https://github.com/go7studio/Go7-Workhorse/commit/9fbaf21f01ce6b978edd5c13c67c359ea3d217da))
* mission follow-ups keep their coordinating brain ([cc0f837](https://github.com/go7studio/Go7-Workhorse/commit/cc0f837f54e96fc0442ea39884099d2192f2130d))
* repair worker path ownership ([86fb3c4](https://github.com/go7studio/Go7-Workhorse/commit/86fb3c45abd37e9c89818bb8efc2b64d6eb83308))

## [0.6.49](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.48...v0.6.49) (2026-08-31)


### Features

* desk access default paths through inbound CLI and MCP ([9635b6d](https://github.com/go7studio/Go7-Workhorse/commit/9635b6d11f08ecfc9bed1064890f737ed321ba26))
* desk access default paths through inbound CLI and MCP ([dc2f330](https://github.com/go7studio/Go7-Workhorse/commit/dc2f330cb48180ea53b858ae5a6c4a3ab92db18c))

## [0.6.48](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.47...v0.6.48) (2026-08-31)


### Bug Fixes

* hide closed nested peer-brief leak in the work fold ([c82b862](https://github.com/go7studio/Go7-Workhorse/commit/c82b86266856f2cd7f6146a2ca3303ba0804a6dd))
* hide closed nested peer-brief leak in the work fold ([c66e5b0](https://github.com/go7studio/Go7-Workhorse/commit/c66e5b0e911a29c2f8f5c07f69f167da6117607b))
* the desk enforces a worker's runtime limit ([#209](https://github.com/go7studio/Go7-Workhorse/issues/209)) ([878e66e](https://github.com/go7studio/Go7-Workhorse/commit/878e66ed874e2f1de5a96f74a47d786de4d5df58))

## [0.6.47](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.46...v0.6.47) (2026-08-31)


### Features

* Connect Cursor writes Workhorse Link into mcp.json ([c42ab04](https://github.com/go7studio/Go7-Workhorse/commit/c42ab0479d592dbb2d9e00cced58a1ffb59a892b))
* Connect Cursor writes Workhorse Link into mcp.json ([e8b5230](https://github.com/go7studio/Go7-Workhorse/commit/e8b523001530a64f5a61bc99feb327ab82a1c761))

## [0.6.46](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.45...v0.6.46) (2026-08-29)


### Bug Fixes

* missions run without a click ([#205](https://github.com/go7studio/Go7-Workhorse/issues/205)) ([7192675](https://github.com/go7studio/Go7-Workhorse/commit/71926752dcd95761d8f519ab4032d532dda3b6a3))

## [0.6.45](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.44...v0.6.45) (2026-08-29)


### Features

* deliver Grok Bot answers that outlive the shim's wait ([#204](https://github.com/go7studio/Go7-Workhorse/issues/204)) ([ad295ba](https://github.com/go7studio/Go7-Workhorse/commit/ad295bad3053ecd7ee7cc4bf385a1a94089a8603))
* gate campaigns and enforce worker paths ([838fb36](https://github.com/go7studio/Go7-Workhorse/commit/838fb3612e2608dce06560fa695d936aacd9dcb3))
* typed worker findings, campaign phase gate, and path ownership ([ed6c142](https://github.com/go7studio/Go7-Workhorse/commit/ed6c1429a64c13057a1aa5c3c685e96d106ab321))


### Bug Fixes

* close campaign gate holes ([93ad3f7](https://github.com/go7studio/Go7-Workhorse/commit/93ad3f749c0e9a3903a391666dff431856c98447))
* gate concurrent opening waves and release path owners ([74d18cf](https://github.com/go7studio/Go7-Workhorse/commit/74d18cf550d4b65c220ee4767a8b92dda978c934))
* keep loose lists, hide disabled usage, expand subagents, drop watch nags ([c7a422c](https://github.com/go7studio/Go7-Workhorse/commit/c7a422c563b1ed45365056e66a564863712129cc))
* opening workers keep their own reservations ([a0a0956](https://github.com/go7studio/Go7-Workhorse/commit/a0a0956d7fc5849f9b2171b402054c6df68215c9))
* preserve opening capacity across failed starts ([7ccccfb](https://github.com/go7studio/Go7-Workhorse/commit/7ccccfb05e18c2f5a317437ed1a2bbd7ccbb0554))
* preserve typed worker findings through bounded reports ([c5828c6](https://github.com/go7studio/Go7-Workhorse/commit/c5828c619abb313a206f64cf8391be50e7798d29))
* reject forged campaign build phases ([6e911ba](https://github.com/go7studio/Go7-Workhorse/commit/6e911baed37fdebfae19b4be7bd665755a0bfc7f))
* ship the 0.6.45 desk polish without a hand version bump ([a77ee5c](https://github.com/go7studio/Go7-Workhorse/commit/a77ee5cab1cb91da0f10eac73fa0aa75c1584862))
* show Cursor CLI install guidance ([5a753d7](https://github.com/go7studio/Go7-Workhorse/commit/5a753d7fb1c2cccee7f545bf896f6520e5b9cc66))
* tighten desk density from the live UI walk ([3e59df3](https://github.com/go7studio/Go7-Workhorse/commit/3e59df3f13db94d98c4dc034a48b57986b5e030b))
* tighten desk density from the live UI walk ([ec34645](https://github.com/go7studio/Go7-Workhorse/commit/ec3464500a3c8a78ccb1db20a8908b271d93b90c))
* tolerate real worker finding receipts ([5f80415](https://github.com/go7studio/Go7-Workhorse/commit/5f80415c6b2ab453e2ab4f47e9b4525be428aa96))

## [0.6.44](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.43...v0.6.44) (2026-08-28)


### Bug Fixes

* hide usage alerts on project info ([ba5dab3](https://github.com/go7studio/Go7-Workhorse/commit/ba5dab35735a0f2c1cf4122487a9695f453e4811))
* never spawn a worker onto a vendor with no leftover ([cb0231f](https://github.com/go7studio/Go7-Workhorse/commit/cb0231f3210bc8358971eae6e44a71d287acb86e))
* never spawn a worker onto a vendor with no leftover ([687a48a](https://github.com/go7studio/Go7-Workhorse/commit/687a48a464d23d038eddac429959e201031a20c4))
* only ever launch Cursor with a slug it listed ([4a328d8](https://github.com/go7studio/Go7-Workhorse/commit/4a328d8c953dafd33b2bd1fc2897dd6bb30724ae))
* only ever launch Cursor with a slug it listed ([84e7a06](https://github.com/go7studio/Go7-Workhorse/commit/84e7a065c9e1c7aee19fe8049435b517b3afe287))
* recover updated runtimes and quiet project info ([6e1f8eb](https://github.com/go7studio/Go7-Workhorse/commit/6e1f8eb39bb2ffbcace5948e43ad75cf27b8805b))
* recover vendor runtimes after updates ([e0127a2](https://github.com/go7studio/Go7-Workhorse/commit/e0127a2880cd887373e5daba551bbb2208adcb26))

## [0.6.43](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.42...v0.6.43) (2026-08-28)


### Bug Fixes

* condense simultaneous usage alerts ([adfacc6](https://github.com/go7studio/Go7-Workhorse/commit/adfacc6bd8690be5d2a539182ea410470e4c76ae))
* condense simultaneous usage alerts ([e375ef4](https://github.com/go7studio/Go7-Workhorse/commit/e375ef446c06e727c488ff1db4a8adceb829a1bb))
* make failed chat forks retryable ([36d0530](https://github.com/go7studio/Go7-Workhorse/commit/36d0530ca8def43648f56bf0b08d5477dcf3cb4d))
* make failed chat forks retryable ([f94270d](https://github.com/go7studio/Go7-Workhorse/commit/f94270d5e516a285c4a5c3ff6d10b072263fa478))

## [0.6.42](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.41...v0.6.42) (2026-08-27)


### Bug Fixes

* launch Cursor families with valid model slugs ([907b445](https://github.com/go7studio/Go7-Workhorse/commit/907b445343504a274c69e82065eeb84f6075a77b))
* launch Cursor families with valid model slugs ([a5d339e](https://github.com/go7studio/Go7-Workhorse/commit/a5d339e3f07e84339231aa5bffb722457b90d30d))

## [0.6.41](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.40...v0.6.41) (2026-08-27)


### Features

* make skills and chat identity feel native ([9b3f0ec](https://github.com/go7studio/Go7-Workhorse/commit/9b3f0ecf236de36c155e5bc460a587c28f7277bb))
* surface matching skills from natural prompts ([87c0ca4](https://github.com/go7studio/Go7-Workhorse/commit/87c0ca42f58f08c037a6b5b03b023fd7dd411341))


### Bug Fixes

* an offloaded picture still resizes, and one dead blob no longer ends a chat ([e90aef6](https://github.com/go7studio/Go7-Workhorse/commit/e90aef6950c48e7a00016b5a55d9242c43e6a8a3))
* keep pictures out of the hot state JSON, verifiably ([0d8c09b](https://github.com/go7studio/Go7-Workhorse/commit/0d8c09b4c9aa279cb3a8b73478f0ee10211706b5))
* pin the blame boundary, tag the save's tail, and correct the numbers ([3706d15](https://github.com/go7studio/Go7-Workhorse/commit/3706d1546a1c2eb17bdda03b3032ea230ee9b685))
* show Codex allowance remaining ([a10764f](https://github.com/go7studio/Go7-Workhorse/commit/a10764ffce48c64ebeefd99b93f49a914f342b89))
* the resized picture can leave the canvas, and a history turn is never empty ([e31cea7](https://github.com/go7studio/Go7-Workhorse/commit/e31cea72aae61ab65f1fdc51f812520a1faf0d9c))
* the stall recorder blames the right window, and the chain cannot die ([f1e1803](https://github.com/go7studio/Go7-Workhorse/commit/f1e18035fd9bdb335aea9571b362ef9578ef95b4))
* the worker token ceiling counts what a worker actually spends ([7d437d0](https://github.com/go7studio/Go7-Workhorse/commit/7d437d0c9907bae96ae6fdce3629d4768ab1145a))
* the worker token ceiling counts what a worker actually spends ([3367069](https://github.com/go7studio/Go7-Workhorse/commit/3367069017d880e15a033a1a0f18a787534a3dfe))
* title vendor chats from user prompts ([ca3fdd0](https://github.com/go7studio/Go7-Workhorse/commit/ca3fdd0c85e2fb2958053fb3ccad480a37dc6d6c))


### Performance Improvements

* record main-process stalls, and stop holding the loop for the disk ([503eb58](https://github.com/go7studio/Go7-Workhorse/commit/503eb58be3256598dd975f2ebffa19c03845df78))
* record main-process stalls, and stop holding the loop for the disk ([7ae4a44](https://github.com/go7studio/Go7-Workhorse/commit/7ae4a4429be8e9ae580b5dd5c0708e44ad19f387))

## [0.6.40](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.39...v0.6.40) (2026-08-26)


### Bug Fixes

* drop idle worker CLIs and parse desk state once per Link request ([9e88028](https://github.com/go7studio/Go7-Workhorse/commit/9e880287c538e0bc1e6954b1c0b30b9b0907049a))
* keep pictures and clones out of the hot state JSON ([28bbf17](https://github.com/go7studio/Go7-Workhorse/commit/28bbf17f55de83e98d211768b77108ae9aeefef3))
* shrink desk state and stop idle workers holding RAM ([e1abc55](https://github.com/go7studio/Go7-Workhorse/commit/e1abc55d0bfc7feb325b82074cf6bc1b37c06f89))
* the worktree sweep must not delete a worker's only copy ([#184](https://github.com/go7studio/Go7-Workhorse/issues/184)) ([8c52290](https://github.com/go7studio/Go7-Workhorse/commit/8c52290dda6cc274686877c2ad7afaed0edb5b6a))
* verify a picture is on disk before dropping the only copy ([334285f](https://github.com/go7studio/Go7-Workhorse/commit/334285f21e46b4b4f3130dd440a8d6a531b6b2f0))

## [0.6.39](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.38...v0.6.39) (2026-08-25)


### Features

* one call shows the whole worker board ([97d0b6d](https://github.com/go7studio/Go7-Workhorse/commit/97d0b6dacd759edf4df7b4bca223a3fb6240751a))
* one call shows the whole worker board ([7fb49f6](https://github.com/go7studio/Go7-Workhorse/commit/7fb49f6937fea2b7c6914e54d54a40293a42169b))
* **routing:** a bot is local because of its address, not its name ([50f5016](https://github.com/go7studio/Go7-Workhorse/commit/50f501677702b570c6533d8a2fb4bf2a276629a1))
* **routing:** a bot is local because of its address, not its name ([d2ea952](https://github.com/go7studio/Go7-Workhorse/commit/d2ea9521e83c00db8a933570b3fe17dff1cd573d))
* tell a harness when its worker finished ([8444de3](https://github.com/go7studio/Go7-Workhorse/commit/8444de3a973606eec777a1edc47617263efab6b3))
* tell a harness when its worker finished ([b55bd80](https://github.com/go7studio/Go7-Workhorse/commit/b55bd80afe1ba7649b0b52a458d96bccb3883ec8))


### Bug Fixes

* a host at capacity is asking for a wait, not reporting a failure ([7d5581b](https://github.com/go7studio/Go7-Workhorse/commit/7d5581bacb3922a649ae335501e39b72dd4bb737))
* a host at capacity is asking for a wait, not reporting a failure ([bfb9621](https://github.com/go7studio/Go7-Workhorse/commit/bfb96213462ec6440b249e48f81d0f0999092739))
* being smarter is free, paying more for it is not ([e41ba61](https://github.com/go7studio/Go7-Workhorse/commit/e41ba6173ac3154d8741110d28a5f439088a54bc))
* being smarter is free, paying more for it is not ([94595af](https://github.com/go7studio/Go7-Workhorse/commit/94595af417580d325b03dd15ca400f0fddcbc97a))
* buffer notifications until the host's framing is known ([af76551](https://github.com/go7studio/Go7-Workhorse/commit/af765518b722871eedd601c6a38eea420b1c8971))
* forbidding a bot is not naming it ([0142817](https://github.com/go7studio/Go7-Workhorse/commit/0142817affbf503b9acb2c0cad1adf57d370a925))
* forbidding a bot is not naming it ([63ad34f](https://github.com/go7studio/Go7-Workhorse/commit/63ad34f965a1cbef0620e195197fa1bfc703ebd2))
* latch the settled flush, and stop racing fs.watch in a test ([f99a6ab](https://github.com/go7studio/Go7-Workhorse/commit/f99a6ab7f41df109ee35499c11f59911fe4e6755))
* the completion notification stops promising a report it never sent ([907893e](https://github.com/go7studio/Go7-Workhorse/commit/907893e68c6104700ece7449da8b747ba295bf7b))
* the completion notification stops promising a report it never sent ([39eb1fe](https://github.com/go7studio/Go7-Workhorse/commit/39eb1fe7a9ee05a1f226b55f98ac8f4db7457455))

## [0.6.38](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.37...v0.6.38) (2026-08-25)


### Bug Fixes

* keep Grok Bot shim registered across updates ([1a788ca](https://github.com/go7studio/Go7-Workhorse/commit/1a788ca6778f637ab5a51fa138a8096bd9f37425))
* keep Grok Bot shim registered across updates ([f2c5a7c](https://github.com/go7studio/Go7-Workhorse/commit/f2c5a7cb7357c984b5d84778ed8c4fb12efb4d7a))

## [0.6.37](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.36...v0.6.37) (2026-08-25)


### Bug Fixes

* make Grok Bot webhook replies durable ([8465683](https://github.com/go7studio/Go7-Workhorse/commit/8465683aef2b80c881fde95de6ddea6ae2430be2))
* make Grok Bot webhook replies durable ([77c9beb](https://github.com/go7studio/Go7-Workhorse/commit/77c9bebea3ef413de291dc36f310da9e2cd32ccd))

## [0.6.36](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.35...v0.6.36) (2026-08-25)


### Bug Fixes

* preserve Grok Bot identity through Link delegation ([9386df6](https://github.com/go7studio/Go7-Workhorse/commit/9386df6d503d50b62c61a0e62f033d906b630ea4))

## [0.6.35](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.34...v0.6.35) (2026-08-25)


### Features

* add durable local capability plane ([9af01b9](https://github.com/go7studio/Go7-Workhorse/commit/9af01b91529abaf8ff08687eaee4f2598655d88b))
* connect Grok Bot instant chats ([b2033cd](https://github.com/go7studio/Go7-Workhorse/commit/b2033cd56f607818ebcee99e7f7ee875882a2f63))
* expose scoped MCP tools to local models ([5f05206](https://github.com/go7studio/Go7-Workhorse/commit/5f052064f609da3f6b051ef1dab4b4a2981ef8da))


### Bug Fixes

* collapsing a project hides its worker list ([d832059](https://github.com/go7studio/Go7-Workhorse/commit/d83205998eddaa791f1f703280c6f60dab2752bc))
* collapsing a project hides its worker list ([473b91a](https://github.com/go7studio/Go7-Workhorse/commit/473b91a1e0993b206c29b4f2bc38917cbca376b2))
* keep Grok Bot instant replies optional ([97cc859](https://github.com/go7studio/Go7-Workhorse/commit/97cc859c46235e10f514075034b7e9993ae02f49))
* keep walkthrough media out of the app ([7e0ae17](https://github.com/go7studio/Go7-Workhorse/commit/7e0ae175b00a64df6e71c628e66b43b7936fa1d4))
* Link accepts Grok Bot handoff spelling ([351b389](https://github.com/go7studio/Go7-Workhorse/commit/351b389996f54d06e872f04c7d94b5393cec3340))
* queued prompts stay on Next, not in the transcript ([0387326](https://github.com/go7studio/Go7-Workhorse/commit/0387326984aa03ad23080c260b3616749c657d15))
* queued prompts stay on Next, not in the transcript ([f4efc02](https://github.com/go7studio/Go7-Workhorse/commit/f4efc027e54bf8d08a8b81e607f69ae711ecf3fe))

## [0.6.34](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.33...v0.6.34) (2026-08-24)


### Features

* record trustworthy routing evidence ([13b5a10](https://github.com/go7studio/Go7-Workhorse/commit/13b5a10ccb87be00695c04f5c69381cce01b1311))


### Bug Fixes

* Grok 4.6 is ACP Grok, not Grok Bot ([9ef2f08](https://github.com/go7studio/Go7-Workhorse/commit/9ef2f08738489dd29c45873e12e3286e51678adb))
* Grok Bot is a calling harness, not an inherited worker ([a62c81c](https://github.com/go7studio/Go7-Workhorse/commit/a62c81c67e3413fb35c9ac170a2d5c3ae9add564))
* honor explicit worker model identity ([650c082](https://github.com/go7studio/Go7-Workhorse/commit/650c08277570318938d2d9eb3d2c42950ab73318))
* keep Grok 4.6 off Grok Bot and idle parents off Failed ([8d05d0d](https://github.com/go7studio/Go7-Workhorse/commit/8d05d0d103dd797611a8d7b91d1cc4cd46eb8720))
* keep worker routing identity truthful ([ed66d2f](https://github.com/go7studio/Go7-Workhorse/commit/ed66d2f7f37a65a05b6bc19f958948d8ddd414e1))
* nested Auto spawn cannot allocate grok-bot ([9f6e23b](https://github.com/go7studio/Go7-Workhorse/commit/9f6e23b8a57cc98cd1784802570680879ba784a3))
* separate Grok client from model identity ([dd620c0](https://github.com/go7studio/Go7-Workhorse/commit/dd620c01fa49a1679244ac6ff665e65940920936))

## [0.6.33](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.32...v0.6.33) (2026-08-23)


### Bug Fixes

* a desk on an isolated profile must not take over the shim keepalive ([1adecc5](https://github.com/go7studio/Go7-Workhorse/commit/1adecc515e20246fe8f2db91531e102bb549a72d))
* a desk on an isolated profile must not take over the shim keepalive ([428ac2d](https://github.com/go7studio/Go7-Workhorse/commit/428ac2d7a304c8217b5825f12864b88e79d9639b))
* drop the import the deterministic rewrite left behind ([6f2b913](https://github.com/go7studio/Go7-Workhorse/commit/6f2b913b380f015bebcaf4d13f335220190e44bd))
* report only the project folders that are there ([dfd2b32](https://github.com/go7studio/Go7-Workhorse/commit/dfd2b321e132c5da9a38d5553a51b849bce0fc40))
* report only the project folders that are there, and stop naming a private project ([4d36249](https://github.com/go7studio/Go7-Workhorse/commit/4d36249b4d423bdf60757dcd384041da6f1b1f51))
* run a chat in a project folder that exists, and name the one that does not ([15041f9](https://github.com/go7studio/Go7-Workhorse/commit/15041f9b22b1c3d117695616c814e45d3949dc3d))
* run a chat in a project folder that exists, and name the one that does not ([1a0bd21](https://github.com/go7studio/Go7-Workhorse/commit/1a0bd21f8c7ba240fd514d937952880e2ca8dcb0))
* the terminal, worktree button and Codex probe pick a live folder too ([d17ee07](https://github.com/go7studio/Go7-Workhorse/commit/d17ee0792215b5b71b9ad09a7eabeaf6727365b4))
* the terminal, worktree button and Codex probe pick a live folder too ([1fe51ee](https://github.com/go7studio/Go7-Workhorse/commit/1fe51ee8ea4811813d1aa623c5fbceb0faa58e68))

## [0.6.32](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.31...v0.6.32) (2026-08-22)


### Bug Fixes

* stop the Grok Bot shim before Windows NSIS replace and stamp Windows releases ([#150](https://github.com/go7studio/Go7-Workhorse/issues/150)) ([3f9a082](https://github.com/go7studio/Go7-Workhorse/commit/3f9a08244c932cbc4a5eaa1142fe8c5509ab6c9a))

## [0.6.31](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.30...v0.6.31) (2026-08-22)


### Bug Fixes

* book Cursor Composer/API tokens and keep reused worker thinking level ([#148](https://github.com/go7studio/Go7-Workhorse/issues/148)) ([7bbc92d](https://github.com/go7studio/Go7-Workhorse/commit/7bbc92d3469a9b6be44c0c85add88d57db1433a2))

## [0.6.30](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.29...v0.6.30) (2026-08-22)


### Bug Fixes

* keep permission asks short when Grok titles a command ([#146](https://github.com/go7studio/Go7-Workhorse/issues/146)) ([45a1b19](https://github.com/go7studio/Go7-Workhorse/commit/45a1b19822b2a658175fb23a6c2b4acb9a12208e))

## [0.6.29](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.28...v0.6.29) (2026-08-22)


### Bug Fixes

* keep Orchestrate transcripts visible while workers stream ([#145](https://github.com/go7studio/Go7-Workhorse/issues/145)) ([ec6632a](https://github.com/go7studio/Go7-Workhorse/commit/ec6632af4c38c14b3914a2c17a501cb714235201))
* remove stale Grok Bot usage snapshots ([0eb6b73](https://github.com/go7studio/Go7-Workhorse/commit/0eb6b737560b5ef4154d1b18cd215126b90266b9))
* restore Grok Bot leftover reader ([#144](https://github.com/go7studio/Go7-Workhorse/issues/144)) ([37ece8a](https://github.com/go7studio/Go7-Workhorse/commit/37ece8a73ba6688df64751d3fcad6526418cd9e5))

## [0.6.28](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.27...v0.6.28) (2026-08-22)


### Bug Fixes

* stop stale Grok Bot shim during Mac updates ([7e28d4a](https://github.com/go7studio/Go7-Workhorse/commit/7e28d4ab7d34bcf59b01f302a791630d2461cd63))

## [0.6.27](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.26...v0.6.27) (2026-08-22)


### Bug Fixes

* keep desk saves durable when vault is locked ([06898e7](https://github.com/go7studio/Go7-Workhorse/commit/06898e794a589814d0912eb2bdd384cffffd0a2e))

## [0.6.26](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.25...v0.6.26) (2026-08-22)


### Bug Fixes

* read Grok Bot capacity from snapshot ([284cd8e](https://github.com/go7studio/Go7-Workhorse/commit/284cd8ed0ce01b1ceabfc956e68bb6b447a85f99))

## [0.6.25](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.24...v0.6.25) (2026-08-22)


### Bug Fixes

* show Grok Bot usage snapshot age ([ca4cd76](https://github.com/go7studio/Go7-Workhorse/commit/ca4cd7688dd7f9938c9c52c8f82e2678f556df59))

## [0.6.24](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.23...v0.6.24) (2026-08-22)


### Features

* ship authenticated Grok Bot Link and truthful usage ([23c83ac](https://github.com/go7studio/Go7-Workhorse/commit/23c83ac123a08fd75de13574c38e73c17217f2be))
* Workhorse owns the Grok Bot loopback shim on Mac and Windows ([65055d2](https://github.com/go7studio/Go7-Workhorse/commit/65055d2a23eeb13b76700be6c553bb8ed1aaae08))


### Bug Fixes

* age stale Grok Bot leftover to unknown ([c11cf56](https://github.com/go7studio/Go7-Workhorse/commit/c11cf567d0452ddf38c1f8fe36d155045e98f501))
* keep Grok Bot usage fresh without polling ([963ffc2](https://github.com/go7studio/Go7-Workhorse/commit/963ffc2613b61f5ff83900cb38968547ea1fe06f))
* require a per-install loopback token on the Grok Bot shim ([1dcdc4e](https://github.com/go7studio/Go7-Workhorse/commit/1dcdc4e29a5143c534bb90ed9f23a306da1cc9aa))

## [0.6.23](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.22...v0.6.23) (2026-08-21)


### Bug Fixes

* map Grok Bot weekly leftover into capacity ([7d09b24](https://github.com/go7studio/Go7-Workhorse/commit/7d09b24838240a86c1b4fc5c750f3d78da23438c))
* map Grok Bot weekly leftover into capacity ([ec40970](https://github.com/go7studio/Go7-Workhorse/commit/ec40970c1795648535ab7c09abbde0fe3f3a5fff))

## [0.6.22](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.21...v0.6.22) (2026-08-21)


### Features

* pin Orchestrate and Mission from the composer + menu ([9a7156a](https://github.com/go7studio/Go7-Workhorse/commit/9a7156a8858169eba3397b75fecc425a876c7c07))
* pin Orchestrate and Mission from the composer + menu ([3aa9f57](https://github.com/go7studio/Go7-Workhorse/commit/3aa9f57c0167a45f1924a1e533f3846fef5f64be))


### Bug Fixes

* Cursor-style project folders toggle closed without leaving the chat ([7e7cd8a](https://github.com/go7studio/Go7-Workhorse/commit/7e7cd8ad29725d52fc390dec529116c227e0ca8f))
* drop the crew-dot preview card from the sidebar ([baf8c72](https://github.com/go7studio/Go7-Workhorse/commit/baf8c72610021a05de65bf09cee8cb293fc1a22e))
* drop the loose Chats list under Projects ([40f401a](https://github.com/go7studio/Go7-Workhorse/commit/40f401a3c66b5442ad07c893d49f441a37569b91))
* keep cancelled workers, leftover, and generic titles honest ([6c8c199](https://github.com/go7studio/Go7-Workhorse/commit/6c8c1998dcc3a076b192cf0aca826021f8347fd3))
* keep model and effort on a running chat instead of Working ([5740e85](https://github.com/go7studio/Go7-Workhorse/commit/5740e8550477b4a314a3e849c1703d09f4392377))
* keep the open chat listed when its project folder is closed ([b26a9cd](https://github.com/go7studio/Go7-Workhorse/commit/b26a9cd68262f0ea7cd4412da6bbf4fea578e3ba))
* lift Changes above a queued prompt so it does not overlap ([8ab377d](https://github.com/go7studio/Go7-Workhorse/commit/8ab377d36287963c2ab81709c446b833417c8e28))
* open project folder is a tray, chevron on whole-row hover ([ddf8805](https://github.com/go7studio/Go7-Workhorse/commit/ddf88058cc1a67e460f43caf8e3f20317fb623c8))
* project rows show a folder that becomes a chevron on hover ([e6069e5](https://github.com/go7studio/Go7-Workhorse/commit/e6069e59e56afc90d1cd70b0b12a3d8a51ad2261))
* show crew status on the vendor dot, not as words ([dd2dd7b](https://github.com/go7studio/Go7-Workhorse/commit/dd2dd7be825ddabf3c91c458eb4f85cc1a7f36b9))
* show only the project name on sidebar folders ([7d0a1d3](https://github.com/go7studio/Go7-Workhorse/commit/7d0a1d32d1c00177d07d82081d920ff5765cb423))
* show the chevron only while the pointer is on the project row ([36ad1d0](https://github.com/go7studio/Go7-Workhorse/commit/36ad1d07779e0632293a3c3c1a03b0c858728309))

## [0.6.21](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.20...v0.6.21) (2026-08-21)


### Features

* add a Grok Bot custom HTTP preset on loopback ([4898859](https://github.com/go7studio/Go7-Workhorse/commit/4898859d31e34cc2a997155229faec18e7ab3729))
* copy a Grok Bot one-shot for Workhorse Link ([c7b3be3](https://github.com/go7studio/Go7-Workhorse/commit/c7b3be3ae9b5a8c7cafe3392b21b7989cbfed95b))
* copy a Grok Bot one-shot for Workhorse Link ([6061d0d](https://github.com/go7studio/Go7-Workhorse/commit/6061d0de07d2516f1c9a39bf79c6721c9dadd9f0))
* Grok Bot custom HTTP preset on loopback 8787 ([ac20693](https://github.com/go7studio/Go7-Workhorse/commit/ac2069326453d77efaf866179d25afba0947343f))
* Grok Bot is a Workhorse Link host with auto-approved tools ([254c7bf](https://github.com/go7studio/Go7-Workhorse/commit/254c7bf0766f4bca14ec11a768e37233be394ea4))
* Grok Bot one-shot auto-approves Workhorse Link tools ([5cc0e24](https://github.com/go7studio/Go7-Workhorse/commit/5cc0e2487eb7a5d21ea53386b191ab71d3949791))
* map Grok Bot as a Workhorse Link host ([5b1810b](https://github.com/go7studio/Go7-Workhorse/commit/5b1810b557e0a55302ba62eba5a925182d4b94b5))


### Bug Fixes

* compact Link chat list so host output caps do not clip it ([f07c345](https://github.com/go7studio/Go7-Workhorse/commit/f07c3451fb04cd1e798b79e07eee2b717aa78c0c))
* compact Link chat list so host output caps do not clip it ([5de7684](https://github.com/go7studio/Go7-Workhorse/commit/5de76846ac35893a9b487aa1bc4b2d179347ed09))
* Grok Bot fail-closed is port 8787 only ([86f019f](https://github.com/go7studio/Go7-Workhorse/commit/86f019f2f8b533cc70a97a467c57cc58f73472b6))
* Grok Bot one-shot names this computer, Mac or Windows ([641293d](https://github.com/go7studio/Go7-Workhorse/commit/641293df95ba4388e8dbbb1f58b004e920e02de6))
* keep the Mac Dock icon after replacing the app ([f9f52ef](https://github.com/go7studio/Go7-Workhorse/commit/f9f52ef695291b4dba5c782c81fc9cf3240ec7b0))
* keep the Mac Dock icon after replacing the app ([93be7e5](https://github.com/go7studio/Go7-Workhorse/commit/93be7e560f8c92d4f0e2404bac7b289512cee13c))

## [0.6.20](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.19...v0.6.20) (2026-08-21)


### Features

* assign a Link mission loop and later read the report ([83b20d3](https://github.com/go7studio/Go7-Workhorse/commit/83b20d36a9fafb1639f07fdc7796a0c5ca021c88))


### Bug Fixes

* Link follow-through is the same from every host ([1d60cbb](https://github.com/go7studio/Go7-Workhorse/commit/1d60cbbebe1a95484d0a2a71cef95d479bb91f07))
* Link follow-through is wait, done, or failed ([100e44e](https://github.com/go7studio/Go7-Workhorse/commit/100e44ea7c9e73d9b6b7a562f8b4d40f34100db3))
* show Auto effort, settle empty replies, route image gen to Grok ([ec98923](https://github.com/go7studio/Go7-Workhorse/commit/ec9892306aa871e9e2197ed7e22d1d81c52aa9d3))
* show Auto effort, settle empty replies, route image gen to Grok ([67d8537](https://github.com/go7studio/Go7-Workhorse/commit/67d8537498f1e410d39e66d4985e92080e0db10e))


### Performance Improvements

* keep large desks and live streams responsive ([cb1bbec](https://github.com/go7studio/Go7-Workhorse/commit/cb1bbec46126469f92b85c0ef78b3b5e51714243))

## [0.6.19](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.18...v0.6.19) (2026-08-20)


### Bug Fixes

* stream chat images and stop Codex first-open freeze ([#120](https://github.com/go7studio/Go7-Workhorse/issues/120)) ([16f3035](https://github.com/go7studio/Go7-Workhorse/commit/16f303512bfca9bc784281b209cb832aa68d7ce5))

## [0.6.18](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.17...v0.6.18) (2026-08-20)


### Bug Fixes

* a silent Codex worker cannot look finished ([3a0362e](https://github.com/go7studio/Go7-Workhorse/commit/3a0362e9ffeac1ee39d3c3d013111e4e1d76da57))
* assign Fable by cost and extra pool, not a lower score ([3804e02](https://github.com/go7studio/Go7-Workhorse/commit/3804e0265a3d4e4af6e9157abbedb3e4612cb5b8))
* cap Chromium caches, copy state backups, and prune dead worktrees ([6e97362](https://github.com/go7studio/Go7-Workhorse/commit/6e973627abcae842bf42a306fcbacf300e665046))
* cap Chromium caches, copy state backups, and prune dead worktrees ([d25c8f0](https://github.com/go7studio/Go7-Workhorse/commit/d25c8f08c5e5c4e5d2abfb0a20966f3c7c669d05))
* clear leftover update caches and stop fsyncing every hot save ([3adb805](https://github.com/go7studio/Go7-Workhorse/commit/3adb80578a680787553627c4aa7593d9e869610f))
* clear leftover update caches and stop fsyncing every hot save ([3558c0f](https://github.com/go7studio/Go7-Workhorse/commit/3558c0fef5f80829b148e1f8169bc44acf261d62))
* one bounded spawn, Claude default stays Sonnet 5 ([e6536c4](https://github.com/go7studio/Go7-Workhorse/commit/e6536c403a1cbc2d08a71be9d6087a35f2aaee4c))
* rank each spawn by intelligence, do not pin Claude ([a811ab6](https://github.com/go7studio/Go7-Workhorse/commit/a811ab60cc9c57bd2c7887cd692f2d7c7f7fb7fa))
* rank spawn by intelligence, assign Fable by cost ([3b70f6a](https://github.com/go7studio/Go7-Workhorse/commit/3b70f6afc951241af02f0ea0538ff73d25cb47da))

## [0.6.17](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.16...v0.6.17) (2026-08-20)


### Bug Fixes

* an uncapped plan reads ∞, and a metered week is no longer hidden ([5007010](https://github.com/go7studio/Go7-Workhorse/commit/50070106d9dac24ee27d89a036ad3ee4b880d2dd))
* an uncapped plan reads ∞, and a metered week is no longer hidden ([4b5f975](https://github.com/go7studio/Go7-Workhorse/commit/4b5f975c5391caa48c5f955bb9530ba353183e95))
* routing knows what the work is about ([fa412c3](https://github.com/go7studio/Go7-Workhorse/commit/fa412c36c8735b6809baa5a07bde7bf8651f8c6a))
* routing knows what the work is about ([5ed41e0](https://github.com/go7studio/Go7-Workhorse/commit/5ed41e02c05e2490fcdc6d62b0466f823df54230))

## [0.6.16](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.15...v0.6.16) (2026-08-20)


### Bug Fixes

* keep Codex skill notices out of replies ([87b5a81](https://github.com/go7studio/Go7-Workhorse/commit/87b5a8136f2359e4111f84a224e6f8cdc33e340f))
* keep folder-bound workers active ([e89009a](https://github.com/go7studio/Go7-Workhorse/commit/e89009a5a792f3149472558cd438a89f8fea1038))
* order live chats by recent activity ([26ce074](https://github.com/go7studio/Go7-Workhorse/commit/26ce07433624c223140570e1a2fe734312308459))
* routing respects the context window, and history stays bounded ([4826f0a](https://github.com/go7studio/Go7-Workhorse/commit/4826f0ac23c9226d5b8984003a961c15b469edce))
* routing respects the context window, and history stays bounded ([cf3efda](https://github.com/go7studio/Go7-Workhorse/commit/cf3efda63a100a19ea79d12e8b39724988b050aa))

## [0.6.15](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.14...v0.6.15) (2026-08-20)


### Features

* routing tells models apart, and free capacity is a filler, not a merit ([8c0bf53](https://github.com/go7studio/Go7-Workhorse/commit/8c0bf53bed360625745702fb96d8f2f2f5fb3429))
* routing tells models apart, and free capacity is a filler, not a merit ([bd0a81e](https://github.com/go7studio/Go7-Workhorse/commit/bd0a81e98e90ef9d010d9ade65464b81dabbd4ec))


### Bug Fixes

* drop unused MCP allow import so typecheck passes ([1a8e6c2](https://github.com/go7studio/Go7-Workhorse/commit/1a8e6c292e6300335dbf66fe2737a53cc64f13a6))
* keep session rules off one machine's folders ([59f04a2](https://github.com/go7studio/Go7-Workhorse/commit/59f04a272932c5224d789aea780e91f73fe29209))
* keep session rules off one machine's folders ([c59d1cc](https://github.com/go7studio/Go7-Workhorse/commit/c59d1ccb3d0a181acf9ddf7b99660824aa8d8b03))
* unbound chats start in the desk base instead of failing ([9e67867](https://github.com/go7studio/Go7-Workhorse/commit/9e67867066e36b73de0cfb08c8c0e7ee838e374a))
* unbound chats start in the desk base instead of failing ([53680f0](https://github.com/go7studio/Go7-Workhorse/commit/53680f0d7e53257863e3b54d0cac35c7c0344c05))

## [0.6.14](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.13...v0.6.14) (2026-08-20)


### Bug Fixes

* book every Codex request including worker sessions ([1eb8dae](https://github.com/go7studio/Go7-Workhorse/commit/1eb8dae6a60ba65bed850d77fe332541e363f859))
* Clear look, last chat, short tools, and Codex usage bills ([c14cd4f](https://github.com/go7studio/Go7-Workhorse/commit/c14cd4f48ee5b3484416483445c4680d2c1335e3))
* open the last thought or tools fold when Worked expands ([455e3c7](https://github.com/go7studio/Go7-Workhorse/commit/455e3c765cb68770797c531a74870e23ce5d6678))
* recover Worked fold after a duplicate-name compile crash ([6b0a6c2](https://github.com/go7studio/Go7-Workhorse/commit/6b0a6c2a3b1b9129f3e63c18c4627ff6fdc039a8))
* ship the Clear transcript look and ease work folds open ([0906283](https://github.com/go7studio/Go7-Workhorse/commit/0906283709126d211c93c350c2a74a966ce67874))
* short MCP tool names, last chat on project click, report-back clock ([a372a45](https://github.com/go7studio/Go7-Workhorse/commit/a372a45d0d97990c623b7dda6b960586f345c408))

## [0.6.13](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.12...v0.6.13) (2026-08-20)


### Features

* assign Auto and spawn from one family table and job tier ([c748c34](https://github.com/go7studio/Go7-Workhorse/commit/c748c34250e354ee0256110f2db4acbdb688bc02))
* collapse Cursor live models into family bases for routing ([3a16613](https://github.com/go7studio/Go7-Workhorse/commit/3a1661313c1572e94eb5ac6e4324e25c98f09188))
* **sidebar:** say who ran a wave and how it went, on the chat row ([1ca3d01](https://github.com/go7studio/Go7-Workhorse/commit/1ca3d019dd17f7ee5fc7948fab19436f51b9e9fe))
* **sidebar:** say who ran a wave and how it went, on the chat row ([804d9d7](https://github.com/go7studio/Go7-Workhorse/commit/804d9d7c75ef8c6a3717bf39bc8c28f16b65b2bb))


### Bug Fixes

* a dead worker takes no new work, and reuse stays inside its wave ([772f3b0](https://github.com/go7studio/Go7-Workhorse/commit/772f3b05c2495183052df8a3e9776884aecae5b9))
* a dead worker takes no new work, and reuse stays inside its wave ([6afe8fe](https://github.com/go7studio/Go7-Workhorse/commit/6afe8feadfcf3237a835c356984a12b6441c929a))
* a wave says who asked for it, what it is, and how it really went ([1ff88a0](https://github.com/go7studio/Go7-Workhorse/commit/1ff88a007d4aa18904ac36ad1416b26f3beff734))
* **mcp:** let a harness attach every file type the desk takes ([fd88545](https://github.com/go7studio/Go7-Workhorse/commit/fd885453ba4150db9fcfc7a2561bdb6f29cc5c2c))
* **mcp:** let a harness attach every file type the desk takes ([7745af1](https://github.com/go7studio/Go7-Workhorse/commit/7745af176a119c55615c1104a30a0ffb74f8e772))
* **mcp:** let a harness mark a slice an auditor, so the check routes deep ([8f1311f](https://github.com/go7studio/Go7-Workhorse/commit/8f1311f237964982299c3020caca9b6f7aeb0f1a))
* **mcp:** let a harness mark a slice an auditor, so the check routes deep ([fa17043](https://github.com/go7studio/Go7-Workhorse/commit/fa17043a7eb2e2d5fa1a2852302fba8c8555dcbd))
* reuse a worker on purpose, not because one was idle ([498dae5](https://github.com/go7studio/Go7-Workhorse/commit/498dae57c11071be9233ead0c41f9650212ca0d6))
* reuse a worker on purpose, not because one was idle ([7e8ab60](https://github.com/go7studio/Go7-Workhorse/commit/7e8ab60df1e14570183597ea0bf4009e0848b921))
* score Gemini as Gemini, not as mini ([1b9f79c](https://github.com/go7studio/Go7-Workhorse/commit/1b9f79cca99955c598a2f848df33cf6c7da284d9))
* spawn job typing ignores parent Auto tier; rank verified Learning outcomes ([3261acf](https://github.com/go7studio/Go7-Workhorse/commit/3261acf7bfa306f11d5fc5affb0069ef67f66578))
* **types:** declare the spawn role store.tsx already reads ([e08929a](https://github.com/go7studio/Go7-Workhorse/commit/e08929a095ea07d6ab07bb59e84cf2adf663946b))

## [0.6.12](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.11...v0.6.12) (2026-08-20)


### Bug Fixes

* keep earlier turns on screen when a new prompt is sent ([737b8bb](https://github.com/go7studio/Go7-Workhorse/commit/737b8bb4f9e3de1dca02f51e5d56efb734f7d913))
* keep earlier turns on screen when a new prompt is sent ([0e8a64e](https://github.com/go7studio/Go7-Workhorse/commit/0e8a64ee4137fee621ab2965b42967e5e4133a5f))

## [0.6.11](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.10...v0.6.11) (2026-08-20)


### Bug Fixes

* ease earlier turns in one at a time ([e9824c9](https://github.com/go7studio/Go7-Workhorse/commit/e9824c9ab6df9c8730e2664ccc6092d3a4fb6cce))
* fill earlier turns before the user hits the top ([40dc37d](https://github.com/go7studio/Go7-Workhorse/commit/40dc37d1f760f677d267d293368678d0b1733ab8))
* hold the transcript still when earlier turns load ([7154ad9](https://github.com/go7studio/Go7-Workhorse/commit/7154ad976bd242a8b62b013a6e93e72865f7f346))
* hold the transcript still when earlier turns load ([9819e4d](https://github.com/go7studio/Go7-Workhorse/commit/9819e4dd54d0d11c99d65b97a833e19ac8c55f8b))
* let earlier turns paint above a live scroll ([8d0ee6a](https://github.com/go7studio/Go7-Workhorse/commit/8d0ee6a1c472310495b742496bd7f635635d42a0))
* load earlier turns when the user scrolls to the top ([53c4edd](https://github.com/go7studio/Go7-Workhorse/commit/53c4edd339c81e1225f92e2baae1bbd4dd92d26a))
* load earlier turns when the user scrolls to the top ([34a4c3e](https://github.com/go7studio/Go7-Workhorse/commit/34a4c3e1f30bcf88c0f226da7dff3f18540403dd))
* lock the transcript to the turn the user was looking at ([7a452f9](https://github.com/go7studio/Go7-Workhorse/commit/7a452f93a3d0a4cb921baa17eb3de81c789ab780))
* page earlier turns in windows of ten ([91ed65c](https://github.com/go7studio/Go7-Workhorse/commit/91ed65c1c92ca2c382e2480cca2841778afbcb42))
* remount the desk after a hot-reload crash ([ade10d9](https://github.com/go7studio/Go7-Workhorse/commit/ade10d9cb1d0de19c0977b24b76ab40411fd5091))

## [0.6.10](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.9...v0.6.10) (2026-08-20)


### Features

* group Add Bot presets by billing and add Vercel, Kimi Code, and Gemini ([36c7e24](https://github.com/go7studio/Go7-Workhorse/commit/36c7e24cb3f5feefde2c6628dc315c00537b0471))


### Bug Fixes

* a hand-fired release must still stamp channel=release ([387b3ad](https://github.com/go7studio/Go7-Workhorse/commit/387b3ad5fe63f1cf38eabcf7f8d6c0f675ed4182))
* persist spawned workers, and salvage the usable half of three branches ([8419ba4](https://github.com/go7studio/Go7-Workhorse/commit/8419ba4b4cc5b44c324c41ca07b7c13ca195fb09))
* **run:** hold a verify reserve, reset reused budgets, record takeover ([aa8cfbb](https://github.com/go7studio/Go7-Workhorse/commit/aa8cfbb4cdd5902e31207718629a4b43c6b91f2e))

## [0.6.9](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.8...v0.6.9) (2026-08-19)


### Features

* admit a plan step only after a sibling auditor ([c8b38a3](https://github.com/go7studio/Go7-Workhorse/commit/c8b38a3ee59caa5608969bf22eeb39c47ada2343))
* capture inbound Workhorse Link calls in Learning ([ed81fd8](https://github.com/go7studio/Go7-Workhorse/commit/ed81fd8606c615891806b7d3946ce8b44b13c71c))
* capture inbound Workhorse Link calls in Learning ([04f527d](https://github.com/go7studio/Go7-Workhorse/commit/04f527d0057c7d8096e80cee17545128b4865ad3))
* harden provider and eval durability ([9331de0](https://github.com/go7studio/Go7-Workhorse/commit/9331de04c3409bd592b33af6526f1d9031fb82ed))


### Bug Fixes

* auditor admission only covers builder steps ([aa83052](https://github.com/go7studio/Go7-Workhorse/commit/aa830527fdb5cc3e1997e82055a26f3353bacb36))
* bind work to exact session scope ([4da70d6](https://github.com/go7studio/Go7-Workhorse/commit/4da70d6a02197e623602a1d19455b401b3fcef98))
* **coordination:** accept valid mission passes that mix roles ([d408cf5](https://github.com/go7studio/Go7-Workhorse/commit/d408cf5793f6fa94c7d603effca3a199afd539ef))
* **coordination:** cap workhorse_await_agents to a short cursor poll ([b70dec3](https://github.com/go7studio/Go7-Workhorse/commit/b70dec3cced0f4cb3136926d799a24d777f329c2))
* **coordination:** desk-owned join and fail-closed routing ([7131fe0](https://github.com/go7studio/Go7-Workhorse/commit/7131fe0986ab49c0d976f81d6738afc808afe845))
* **coordination:** keep named workers as durable addresses ([e6267e0](https://github.com/go7studio/Go7-Workhorse/commit/e6267e031c4bad83d6a4598f190ad0f9969028a3))
* **coordination:** make cancel-agent cover worker sessions and external tasks ([4a1cc13](https://github.com/go7studio/Go7-Workhorse/commit/4a1cc13cdf1a597ef7d0f1fcad8ba896755b1133))
* idle reconciled workers after restart ([4366d03](https://github.com/go7studio/Go7-Workhorse/commit/4366d038d195d839fa87d6b424681506f1b31a84))
* ordinary plans stay human; product asks carry a default ([d61edcd](https://github.com/go7studio/Go7-Workhorse/commit/d61edcd7115acefc1de5c2d43a45c96e07c598b3))
* persist and reconcile long-running work ([03ad024](https://github.com/go7studio/Go7-Workhorse/commit/03ad02499c0035adf3f3d485c00ca53b1535eb87))
* reopen Windows in-app updates via Task Scheduler ([577e783](https://github.com/go7studio/Go7-Workhorse/commit/577e7835cc782cb8536cec2a3ab199f374a0ac94))
* reopen Windows in-app updates via Task Scheduler ([628e463](https://github.com/go7studio/Go7-Workhorse/commit/628e4635ffeef3cbd7a72ecfca64017a6aeee256))
* **routing:** derive period from real reset cadence, scale reserve by time-to-reset ([eb50225](https://github.com/go7studio/Go7-Workhorse/commit/eb502256d97961d519385bf3121f411dea0374ca))
* unbreak main and stop shipping 506MB of unreachable agent binaries ([be8ec88](https://github.com/go7studio/Go7-Workhorse/commit/be8ec886c5d5d8d9763b76bcdd8b903c5d8cd76c))
* worker token ceiling meters this slice, not the repo ([24fa642](https://github.com/go7studio/Go7-Workhorse/commit/24fa6426a60d4214fe030424945afe9d38d3893d))

## [0.6.8](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.7...v0.6.8) (2026-08-19)


### Features

* harnesses can query leftover as a read-only MCP tool ([d9785fb](https://github.com/go7studio/Go7-Workhorse/commit/d9785fbb7254f3ec4a5d04d665a9eab2054e400a))
* leftover query for harnesses, vaulted bots, and mesh gates ([b252a29](https://github.com/go7studio/Go7-Workhorse/commit/b252a298db4dc2fa08501cb4ce677fbe53724f88))
* standard leftover wiring for major custom hosts ([98c6a46](https://github.com/go7studio/Go7-Workhorse/commit/98c6a4636c5f1f2e7a442e043a8ff0ecb49bac3f))
* the workhorse command — Link's CLI on your PATH ([89efc4a](https://github.com/go7studio/Go7-Workhorse/commit/89efc4af01e68224d1dcf33c5371307bcc4ccf4e))
* Workhorse Link — one way in for every outside harness ([fe51c6a](https://github.com/go7studio/Go7-Workhorse/commit/fe51c6a07ab5dfade6d62e42d00c35a829b25b03))
* Workhorse Link — one way in for every outside harness ([0044a23](https://github.com/go7studio/Go7-Workhorse/commit/0044a23c8b998aebbed718816f0de59be7c6e9b8))


### Bug Fixes

* a named desk spawn does not pick a harness ([9725d67](https://github.com/go7studio/Go7-Workhorse/commit/9725d674164b43bf3d93282e3c3a7cc1b1106dfb))
* a named desk spawn does not pick a harness ([61d98f5](https://github.com/go7studio/Go7-Workhorse/commit/61d98f55ece2590fde429e5a125909801272055c))
* every mutating Link call carries the envelope, and the dead ends are gone ([68d82a0](https://github.com/go7studio/Go7-Workhorse/commit/68d82a09d63f0f09ea52e24c8d3dea3faa018314))
* every mutating Link call carries the envelope; the workhorse command ([605f5d4](https://github.com/go7studio/Go7-Workhorse/commit/605f5d4613f74555055d8da663d755cd75b82c32))
* idle a goal round once, and never on compact-done ([15de90c](https://github.com/go7studio/Go7-Workhorse/commit/15de90cd13b0998d59ea5a3113681db6200e3bc1))
* keep studio identity and signing material out of the repo ([90f97e5](https://github.com/go7studio/Go7-Workhorse/commit/90f97e59e68263234a7e0eadc87993617694a749))
* keep the update control beside Settings ([f910008](https://github.com/go7studio/Go7-Workhorse/commit/f91000883a586d8d39aaa076789c6f6fd94fc807))
* make usage metering authoritative ([88559c2](https://github.com/go7studio/Go7-Workhorse/commit/88559c295fbd8edd46a416198414181a6c4d8c65))
* privileged IPC channels answer only the desk window ([eee5201](https://github.com/go7studio/Go7-Workhorse/commit/eee5201c0eedb286f2ee2bb270ad683ae1e7f398))
* run goal rounds, the turn log, and compact occupancy on the live path ([9bf7eba](https://github.com/go7studio/Go7-Workhorse/commit/9bf7ebab5824ca447553621a2be25a33f3f4647a))
* the sandbox contains the real path, and the repo says what it protects ([a09138a](https://github.com/go7studio/Go7-Workhorse/commit/a09138a1ff4521dce3db7e33fa63743859d8b845))
* vaulted custom bots stay callable, and harness mesh uses one policy ([2651d19](https://github.com/go7studio/Go7-Workhorse/commit/2651d195bce02dce2a862d9d0a563af29185857b))

## [0.6.7](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.6...v0.6.7) (2026-08-19)


### Bug Fixes

* reopen Workhorse after a Windows in-app update ([#79](https://github.com/go7studio/Go7-Workhorse/issues/79)) ([eaa7441](https://github.com/go7studio/Go7-Workhorse/commit/eaa744136331d808fc69cb4c57fba0b7b188ea52))

## [0.6.6](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.5...v0.6.6) (2026-08-19)


### Features

* goal rounds, fresh worker loops, and a per-chat turn log ([69b56d5](https://github.com/go7studio/Go7-Workhorse/commit/69b56d5c7c59ef86772bfdc2f08443cde6d38dee))


### Bug Fixes

* close full eval orchestration gaps ([74e2c18](https://github.com/go7studio/Go7-Workhorse/commit/74e2c1847879ee6158cde9c4555ec38f4076de50))
* MiniMax leftover tracks and the Changes dock stays put ([#78](https://github.com/go7studio/Go7-Workhorse/issues/78)) ([48698e9](https://github.com/go7studio/Go7-Workhorse/commit/48698e95df2a4c1b346e5c85305b3d47911d5692))
* preserve fresh worker handoffs across MCP ([e638525](https://github.com/go7studio/Go7-Workhorse/commit/e638525ebfa3cb53b700c15fc4f0a2f78e385c8f))
* route approved API models and harness agents ([62630ce](https://github.com/go7studio/Go7-Workhorse/commit/62630ceec68c271bc94975e0e8469f7eca98c420))
* send the handoff, not the parent slice, to a fresh worker ([4f59a1e](https://github.com/go7studio/Go7-Workhorse/commit/4f59a1e65483a31200ce0e825ee0dc0905e6304c))

## [0.6.5](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.4...v0.6.5) (2026-08-19)


### Bug Fixes

* make adaptive mission continuation reliable ([ba21a99](https://github.com/go7studio/Go7-Workhorse/commit/ba21a99e259724325d00bcc09f10a511baf24491))

## [0.6.4](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.3...v0.6.4) (2026-08-19)


### Bug Fixes

* keep a slowly loading chat pinned to the latest turn ([#74](https://github.com/go7studio/Go7-Workhorse/issues/74)) ([806b4c9](https://github.com/go7studio/Go7-Workhorse/commit/806b4c97790e00ea3f195ffc2bbce23c76340475))


### Performance Improvements

* keep large desks responsive ([c67910a](https://github.com/go7studio/Go7-Workhorse/commit/c67910a522d0598fbab190c4a878d1ef9518305f))

## [0.6.3](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.2...v0.6.3) (2026-08-19)


### Features

* add adaptive goal and mission loops ([c37dbd2](https://github.com/go7studio/Go7-Workhorse/commit/c37dbd23f2ccd657fd7e86adb06134996c883397))
* surface available updates beside settings ([838c729](https://github.com/go7studio/Go7-Workhorse/commit/838c729eca0636c3ecf673bc0db65555508649b1))
* Windows installs a newer desk from inside Workhorse ([#68](https://github.com/go7studio/Go7-Workhorse/issues/68)) ([31e9a98](https://github.com/go7studio/Go7-Workhorse/commit/31e9a9838e9b6b1089413f1e1e73dbc058f3c5c8))


### Bug Fixes

* paint a long chat across frames instead of locking the desk ([#73](https://github.com/go7studio/Go7-Workhorse/issues/73)) ([c4878ea](https://github.com/go7studio/Go7-Workhorse/commit/c4878eaaed6207bd9c60d251c243f79ac7f75c92))
* scope delegated missions to their worker wave ([eec9b09](https://github.com/go7studio/Go7-Workhorse/commit/eec9b096baa9bcfbf4e7ae2d822e14983d6d73eb))
* selecting a long chat no longer freezes the desk ([#72](https://github.com/go7studio/Go7-Workhorse/issues/72)) ([cb35479](https://github.com/go7studio/Go7-Workhorse/commit/cb35479c066deb8bc1df4d80cea733a1ef0ac4e5))
* the Harnesses card reads at a glance instead of as a paragraph ([f5b754b](https://github.com/go7studio/Go7-Workhorse/commit/f5b754b2363567bdc237434c6a52affda9bfdeab))
* the Harnesses card reads at a glance instead of as a paragraph ([6e93b82](https://github.com/go7studio/Go7-Workhorse/commit/6e93b82566a678f3222d882679c7c38936330e96))

## [0.6.2](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.1...v0.6.2) (2026-08-18)


### Features

* put user copy, fork and edit under the bubble and keep them visible


### Bug Fixes

* make the whole Changes capsule the expand target
* keep Changes clipped while it folds, then ease width on close
* pin Changes above the message field so image thumbs do not lift it
* hide extra Changes metadata when the card is squeezed
* score Changes +/- without walking the project tree
* play each usage ring intro only once


## [0.6.1](https://github.com/go7studio/Go7-Workhorse/compare/v0.6.0...v0.6.1) (2026-08-18)


### Features

* count what a vendor's own subagent spends ([fc6364a](https://github.com/go7studio/Go7-Workhorse/commit/fc6364a6aaf3a898bc32ff170a7dbf49f0f82f45))
* count what a vendor's own subagent spends ([f7973f2](https://github.com/go7studio/Go7-Workhorse/commit/f7973f2456c765fca0132cccf3667efececbbd73))
* FileViewer and Changes stay honest ([68a7606](https://github.com/go7studio/Go7-Workhorse/commit/68a760648f269f1927d6166d543fa24837dc7327))
* keep FileViewer and Changes honest so the desk can ship as 0.5.1 ([4e8b49c](https://github.com/go7studio/Go7-Workhorse/commit/4e8b49cca9640ed51b4f343bdd5c6428ded878a3))


### Bug Fixes

* a worker is launched with worker rules and offered only worker tools ([1b3e7a2](https://github.com/go7studio/Go7-Workhorse/commit/1b3e7a2afbc56e063e02092a15a62590add21c89))
* a worker is launched with worker rules and offered only worker tools ([cf75122](https://github.com/go7studio/Go7-Workhorse/commit/cf75122e5b9469b916f7b529cd68ca9f1487355e))
* keep pre-1.0 releases on patch cadence ([b2f069e](https://github.com/go7studio/Go7-Workhorse/commit/b2f069e230a48c1604ae95d9fecf17949e84ea89))
* keep pre-1.0 releases on patch cadence ([2ef8aff](https://github.com/go7studio/Go7-Workhorse/commit/2ef8affd4a1c1b9b8a7f8f4650462a46b040674e))
* keep Windows-cited paths intact on POSIX hosts ([820ed31](https://github.com/go7studio/Go7-Workhorse/commit/820ed31bf091a44c6098c1fc910c232a7f464205))
* make harness delegation execution-first ([58c9d35](https://github.com/go7studio/Go7-Workhorse/commit/58c9d35a3326131645023f90769a83b040adfc2f))
* roll long work timelines into an Earlier fold ([ff8e729](https://github.com/go7studio/Go7-Workhorse/commit/ff8e7298786ba3753d080943a22f186c6ff18a59))
* show tool names instead of a stack of 1 tool folds ([331d87d](https://github.com/go7studio/Go7-Workhorse/commit/331d87d64e8230d14f69bc0d7785cdda8bb52e01))
* typecheck FileViewer after rebase onto main ([f6b5d38](https://github.com/go7studio/Go7-Workhorse/commit/f6b5d38d886c3551e6dced4e1e12fcd909a6334e))

## [0.6.0](https://github.com/go7studio/Go7-Workhorse/compare/v0.5.1...v0.6.0) (2026-08-18)


### Features

* a try desk packs the current tree beside production ([745f090](https://github.com/go7studio/Go7-Workhorse/commit/745f090d289ec39ab4e1e60eae85121dce8ff7d8))
* a try desk packs the current tree beside production ([264a164](https://github.com/go7studio/Go7-Workhorse/commit/264a16446d98f296b6a6a995536e5424fe413f23))
* OpenClaw and Hermes join as agent systems ([a265fba](https://github.com/go7studio/Go7-Workhorse/commit/a265fba9e8505db5bb9a65fa9a0fb9fa45cfe24f))


### Bug Fixes

* Mac release tests cannot hang on a dead bridge ([fa64d3d](https://github.com/go7studio/Go7-Workhorse/commit/fa64d3d4d170bc0f02117cad440971070547ada6))
* Mac release tests cannot hang on a dead bridge ([49c662a](https://github.com/go7studio/Go7-Workhorse/commit/49c662a4873e5598a1832d486b6e4eeea22e431a))
* prevent concurrent worker name collisions ([88a3d55](https://github.com/go7studio/Go7-Workhorse/commit/88a3d55996730956a48b44686296017be2d4a9a6))

## [0.5.1](https://github.com/go7studio/Go7-Workhorse/compare/v0.5.0...v0.5.1) (2026-08-18)


### Bug Fixes

* a goal that asks for bots gets desk workers ([56ddcc0](https://github.com/go7studio/Go7-Workhorse/commit/56ddcc0fd99975a588c736b46b46e256164065ad))
* a goal that asks for bots gets desk workers, and vendor subagents are named ([be02c25](https://github.com/go7studio/Go7-Workhorse/commit/be02c257815d0833ef066d3b578fb7c022756692))
* contain live work and changes ([ec3edf9](https://github.com/go7studio/Go7-Workhorse/commit/ec3edf90e747a20443a216ecffe967cab593e567))
* keep consecutive tool calls in one work fold ([51e6425](https://github.com/go7studio/Go7-Workhorse/commit/51e6425c96ae7007e6b71fadce2e8f92d400a3c1))
* keep consecutive tool calls in one work fold ([7f690f6](https://github.com/go7studio/Go7-Workhorse/commit/7f690f6b2f56c9c0f320b390200532adf084d333))
* name a vendor's own subagent instead of losing it ([ae6da98](https://github.com/go7studio/Go7-Workhorse/commit/ae6da982515ffac35f97f5b254955d50ae594692))
* typing no longer rewrites every saved chat ([2bed53a](https://github.com/go7studio/Go7-Workhorse/commit/2bed53a95e5f4094f76bb8b804511333ed0ed72f))
* typing no longer rewrites every saved chat ([4e8012d](https://github.com/go7studio/Go7-Workhorse/commit/4e8012d7bbc4fad95ed600291ad36a52ffc5d6f8))

## [0.5.0](https://github.com/go7studio/Go7-Workhorse/compare/v0.4.1...v0.5.0) (2026-08-18)


### Features

* add agent and mismatch intelligence lanes ([77b601e](https://github.com/go7studio/Go7-Workhorse/commit/77b601e6bd9956fc8508457efd820776ffc11ce0))


### Bug Fixes

* make chat timestamps compact ([2285547](https://github.com/go7studio/Go7-Workhorse/commit/2285547309b5d7fedf62dff17d530cae7b685558))
* make learning consume the private event index ([6146f4b](https://github.com/go7studio/Go7-Workhorse/commit/6146f4bafdc66ee69fdb25204c045b9c209cc637))
* reject empty intelligence for explicit rules ([b562ac5](https://github.com/go7studio/Go7-Workhorse/commit/b562ac56ba7a9161353bef79697e467d39d62071))
* separate human intelligence from agent evidence ([bcac556](https://github.com/go7studio/Go7-Workhorse/commit/bcac556e552379113369676126408498dfefdf0e))

## [0.4.1](https://github.com/go7studio/Go7-Workhorse/compare/v0.4.0...v0.4.1) (2026-08-18)


### Bug Fixes

* keep eval target synced with releases ([e494675](https://github.com/go7studio/Go7-Workhorse/commit/e4946755014f220ed882e512642395252fa17741))
* keep release validation synchronized ([19c3687](https://github.com/go7studio/Go7-Workhorse/commit/19c368788da752f2c54123283466b47e8447d498))
* let macOS updates recognize mounted disk images ([6dde2ca](https://github.com/go7studio/Go7-Workhorse/commit/6dde2ca401ad0353f32246d3d4885077d9e95d05))
* mac updater recognizes the mounted disk image ([f88e8e2](https://github.com/go7studio/Go7-Workhorse/commit/f88e8e2731eb073d56066eaf309df1e9bc4689ad))
* preserve the existing release tag format ([d11c133](https://github.com/go7studio/Go7-Workhorse/commit/d11c133ecb507069f0d0765227c8857e7a11c4e1))
* preserve the existing release tag format ([e142073](https://github.com/go7studio/Go7-Workhorse/commit/e14207353bd13b717f48a20aaa8e888262944e6f))
* restore the published release baseline ([a444eaa](https://github.com/go7studio/Go7-Workhorse/commit/a444eaaea070ff075d5a0db234c6e44c095ed472))
* restore the published release baseline ([5c099b8](https://github.com/go7studio/Go7-Workhorse/commit/5c099b8350a11e9c66d6d3bb79493cfac890a8c9))

## [0.4.0](https://github.com/go7studio/Go7-Workhorse/compare/v0.3.2...v0.4.0) (2026-08-18)


### Features

* learning compiler is a custom bot and can backfill a day ([4ecf068](https://github.com/go7studio/Go7-Workhorse/commit/4ecf0685247ab327ce042541fa5f1cd36af66699))


### Bug Fixes

* Changes list shows real +/- and stops crowding the row ([6ee7114](https://github.com/go7studio/Go7-Workhorse/commit/6ee71148b98ecc7a2b7411a7f7919b2a615b413b))
* chat stamps say minutes, one hour, two days ([503da5a](https://github.com/go7studio/Go7-Workhorse/commit/503da5a8884441bf576dd73cfbd05952582a0d76))
* composer grows to half the pane ([2d16321](https://github.com/go7studio/Go7-Workhorse/commit/2d1632179fbe181f320b59981c3b3de515918083))

## [0.3.2](https://github.com/go7studio/Go7-Workhorse/compare/v0.3.1...v0.3.2) (2026-08-18)


### Bug Fixes

* a Mac installer can install the GitHub update it found ([1004e41](https://github.com/go7studio/Go7-Workhorse/commit/1004e41dbc71e7d8b04662e83d512bdf17c90227))
* a Mac installer can install the GitHub update it found ([c678eaa](https://github.com/go7studio/Go7-Workhorse/commit/c678eaae5854632234196e32fc4071bab7f96514))
* keep development runs out of Keychain ([ef4f0e5](https://github.com/go7studio/Go7-Workhorse/commit/ef4f0e53a2de54fd42c542ba558cd8df1a8a067c))
* local packages stop opening the production Keychain ([e26dd7b](https://github.com/go7studio/Go7-Workhorse/commit/e26dd7b3ea101892e1042b681b534eef40756e54))

## [0.3.1](https://github.com/go7studio/Go7-Workhorse/compare/v0.3.0...v0.3.1) (2026-08-17)


### Bug Fixes

* a custom bot is told the conversation, so Kimi and MiniMax remember ([d6d6d66](https://github.com/go7studio/Go7-Workhorse/commit/d6d6d66800af7ad11fd7008a2c4c57a74217807a))
* a custom bot is told the conversation, so Kimi and MiniMax remember ([520f62e](https://github.com/go7studio/Go7-Workhorse/commit/520f62e6c482c2c7b61fb1638af8c7bfc24cded2))

## [0.3.0](https://github.com/go7studio/Go7-Workhorse/compare/v0.2.0...v0.3.0) (2026-08-17)


### Features

* workers have names and are reused instead of started again ([#31](https://github.com/go7studio/Go7-Workhorse/issues/31)) ([b512a4f](https://github.com/go7studio/Go7-Workhorse/commit/b512a4f26a0399ca605598450701c96ace47fa3a))


### Bug Fixes

* a worker the desk interrupted can be picked up again ([5a21341](https://github.com/go7studio/Go7-Workhorse/commit/5a213415b65780d34ef0878eb5d185b93b9807ab))
* a worker the desk interrupted can be picked up again ([472d855](https://github.com/go7studio/Go7-Workhorse/commit/472d85548854d28bc69c8d88ce5cb20e3889315a))
* publishing can move the release label it is told to move ([f76e41c](https://github.com/go7studio/Go7-Workhorse/commit/f76e41c8e8e73b0ba1b2a52a919e397929c7339d))

## [0.2.0](https://github.com/go7studio/Go7-Workhorse/compare/v0.1.10...v0.2.0) (2026-08-17)


### Features

* a custom bot is a connection with the models you approve on it ([31bac08](https://github.com/go7studio/Go7-Workhorse/commit/31bac08822a09273d621cb70441169b20e113602))
* a custom bot is a connection with the models you approve on it ([3aaae57](https://github.com/go7studio/Go7-Workhorse/commit/3aaae571276edb465671b5176f13adb1dcd84125))


### Bug Fixes

* cut a release when the version changes, not when package.json is touched ([446ba27](https://github.com/go7studio/Go7-Workhorse/commit/446ba274028ceaabfeebac7ff5c57d26ae39fd71))
* cut a release when the version changes, not when package.json is touched ([3c61328](https://github.com/go7studio/Go7-Workhorse/commit/3c61328101b5d4461081d3d45e9d833412dbe903))
* release-please can open the next release pull request ([7017711](https://github.com/go7studio/Go7-Workhorse/commit/7017711a70ef53e5e96fbba6bc8d66177485c610))
* the macOS install script actually installs ([a146fb5](https://github.com/go7studio/Go7-Workhorse/commit/a146fb5c5f35b9210c2f92cbb623b89a8c7aa807))

## [0.1.10](https://github.com/go7studio/Go7-Workhorse/compare/v0.1.9...v0.1.10) (2026-08-17)


### Bug Fixes

* Intel Macs get an installer ([5f0a747](https://github.com/go7studio/Go7-Workhorse/commit/5f0a7477050156ce8775d9090734e352c732a0cc))
* Settings → Routing is the desk's own routing, on by default; new chats are manual ([08e710d](https://github.com/go7studio/Go7-Workhorse/commit/08e710dc2bda8c0bbc0356689dc1cf2596c94fc8))
* Settings → Routing is the desk's own routing, on by default; new chats are manual ([4e5c861](https://github.com/go7studio/Go7-Workhorse/commit/4e5c861625900b9a2025c31fc0210ea0b8d1d9a3))
* stop calling a working turn "finished without a visible reply" ([4ea8efb](https://github.com/go7studio/Go7-Workhorse/commit/4ea8efb108f6656ab3ea416789ac09bf60688a53))
* stop calling a working turn "finished without a visible reply" ([f091cac](https://github.com/go7studio/Go7-Workhorse/commit/f091cacaeeb3f07836c68d9e3085c9b29e222fd9))
* the chip that actually renders says Auto; the setup panel's slider steps aside ([960a3c1](https://github.com/go7studio/Go7-Workhorse/commit/960a3c1c4a09e064d79d7c5ce755497a6c9524fb))

## [0.1.9](https://github.com/go7studio/Go7-Workhorse/compare/v0.1.8...v0.1.9) (2026-08-17)


### Bug Fixes

* a lineup can spawn one worker per bot on the desk ([3372a0c](https://github.com/go7studio/Go7-Workhorse/commit/3372a0cea9ec4e69199aa2d29f0700d0b5f7ace5))
* Claude launches when the CLI is not on PATH ([a7a69c3](https://github.com/go7studio/Go7-Workhorse/commit/a7a69c3ff70cc658af34b1f5d842d8230b911089))
* Cursor's tools find git and node from a packaged build ([e7acfc8](https://github.com/go7studio/Go7-Workhorse/commit/e7acfc856c36915a39cb411cfeaf90b659864343))
* meter tokens by where each count came from, not by how big it is ([8274810](https://github.com/go7studio/Go7-Workhorse/commit/8274810c873801110c39ed853f7d8620acaca373))
* meter tokens by where each count came from, not by how big it is ([6c5ae48](https://github.com/go7studio/Go7-Workhorse/commit/6c5ae48b93a65fee6d76be79f2ae1c2952c4fd59))
* one join per lineup when the orchestrator awaits its workers ([c1437e2](https://github.com/go7studio/Go7-Workhorse/commit/c1437e216b425627447a9e17eef9e11d5e76056e))
* Settings reads like System Settings, and Routing explains itself ([40c411b](https://github.com/go7studio/Go7-Workhorse/commit/40c411b6a51113ab8294ec7f786c2b38402959f8))
* Settings reads like System Settings, and Routing explains itself ([da18923](https://github.com/go7studio/Go7-Workhorse/commit/da189235ec459e7575ac7858c530b3d5850037c2))
* the join fires on its own after the workers finish ([74111a1](https://github.com/go7studio/Go7-Workhorse/commit/74111a172bd171a791776dc8ec29f84b64b9bb3d))

## [0.1.8] — 2026-08-17

- A turn’s work popout keeps thinking and tool calls in the order they
  happened: think, tool, think. Finished hops close so the open fold is
  the current phase; click a finished dot to expand it again.
- Profile shows Your Workhorse as tiny moving blobs of the bots you have
  called. Spend sets how many of each color; they merge in space without
  mixing into a new one.
- Project home Edited opens the file on disk. Rows keep who and when, and
  drop git `+/−` counts that read as thousands of adds on a folder that is
  not a repo.
- Chat rows and turns show when you last sent a prompt.
- A private learning store lives on your own disk, and the public desk no
  longer ships a Go7 Play Billing skill.
- Cursor models stay in step with the live CLI, including Auto.
- Mac releases require notarization, and the installer removes the old
  Workhorse.app name.

## [0.1.7] — 2026-08-16

Cut so that Windows has an installer again: 0.1.6 published only a dmg,
because its Windows job failed on the Cursor tests before packaging.

- Cursor discovery tests declare the platform they mean, so they pass on
  Windows as well as here. The adapter was always right; the tests inherited
  whichever machine ran them.
- Repository moved to the Go7 Studio organization. The update checker pointed
  at the old owner, so an installed build asked a personal account about
  releases the organization publishes.
- CI runs build, test and a secret scan on Linux, Windows and macOS for every
  push and pull request, instead of only when the version changes.
- Release artifact matching survives the rename to Go7 Workhorse.
- MIT licence, CODEOWNERS, a launch checklist, an architecture diagram, and a
  README that leads with what the desk is for.
- A macOS install script that reads the releases API.
- Mac folder grants are kept, and Cursor skills are listed on the desk.

## [0.1.6] — 2026-08-16

- Cursor ACP detection and its smoke test hardened.
- Recovered work calls show elapsed time.
- Eval coverage extended over production regressions.

## [0.1.5] — 2026-08-16

- Plan orchestration hardened: multi-wave wakeups repaired, nested helpers
  routed from live capacity, completed plan work can reopen, and executable
  plans continue after a worker joins.
- Agent reasoning effort is routed by task, and the sidebar shows each worker's
  model, effort and state.
- Cross-platform Electron packaging fixed.

## [0.1.4] — 2026-08-16

- Agent goals, orchestration and runtime updates integrated.
- Custom-bot provider catalog added.
- Source lookup searches beyond the current folder, and tool rows shorten long
  paths while stored text keeps them whole.
- Working rules written into `AGENTS.md`, with a test that fails on any tracked
  symlink.
- Several tests stopped depending on the machine running them.

## [0.1.2] — 2026-08-15

First release built for both platforms from one commit.

- **macOS support.** Electron-builder mac target, app icon, hardened-runtime
  entitlements, and `dist:mac`.
- **Vendor lookups follow the machine.** One definition of the per-user data
  root — `%LOCALAPPDATA%`, `~/Library/Application Support`, `$XDG_DATA_HOME` —
  instead of a Windows path built on every platform.
- **Claude runs from a packaged build.** The ACP script inside `app.asar` runs
  on Electron's own binary; a system node cannot read an archive and failed with
  `MODULE_NOT_FOUND`.
- **A missing vendor CLI is named**, rather than surfacing as `spawn ENOTDIR`.
- **Login state is honest.** Credential expiry is checked, and on macOS the
  login keychain is read, where the CLI actually stores it.
- **The desk holds its own Claude token** via `setup-token`, so signing in here
  no longer signs the person out of Claude Code.
- **Effort reaches the agent.** Sent as a session config option — the channel
  the agent reads — with Claude's real scale, plus Fast mode and agent persona.
- **CI builds and tests on Windows and macOS**, publishing both installers.

## [0.1.1] — 2026-08-14

- Windows desktop shell with Grok, Codex and Claude adapters, projects and
  chats, the permission bar, and the NSIS installer.

[0.1.8]: https://github.com/go7studio/Go7-Workhorse/releases/tag/v0.1.8
[0.1.7]: https://github.com/go7studio/Go7-Workhorse/releases/tag/v0.1.7
[0.1.6]: https://github.com/go7studio/Go7-Workhorse/releases/tag/v0.1.6
[0.1.5]: https://github.com/go7studio/Go7-Workhorse/releases/tag/v0.1.5
[0.1.4]: https://github.com/go7studio/Go7-Workhorse/releases/tag/v0.1.4
[0.1.2]: https://github.com/go7studio/Go7-Workhorse/releases/tag/v0.1.2
[0.1.1]: https://github.com/go7studio/Go7-Workhorse/releases/tag/v0.1.1
