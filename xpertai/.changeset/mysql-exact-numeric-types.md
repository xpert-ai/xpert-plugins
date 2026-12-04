---
'@xpert-ai/plugin-mysql': patch
---

Declare DECIMAL/NEWDECIMAL and BIGINT query columns with explicit logical types and preserve exact numeric values as strings. Keep SQL NULL values and column declarations for empty results so downstream analytics can normalize results without losing precision.

Align package and runtime metadata with the system installation level and the stable `mysql` artifact namespace, independent of the package version.
