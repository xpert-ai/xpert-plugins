# @xpert-ai/plugin-gemini

## 0.0.6

### Patch Changes

- d79db96: Add Gemini Helium, Gemini 3.8 Flash, and Gemini 3.5 Flash-Lite to the Gemini model catalog, update Gemini 4 Carbon to standard pricing, add built-in tool toggles, and remove retired/superseded preset entries while preserving signed tool call and parameter compatibility for saved Assistant configurations. Also omit `temperature` during credential validation so newer thinking-level models validate cleanly.

## 0.0.5

### Patch Changes

- 792ef20: Add the November text, speech, image and video models. Update provider requests, model capabilities and metering, and migrate new SiliconFlow and Google video jobs to the supported APIs. Remove retired presets from the Gemini, Hunyuan, OpenRouter, SiliconFlow and Google video catalogs. Use TokenHub for official Hunyuan requests. Keep supported regional routes and polling for previously submitted video jobs.
