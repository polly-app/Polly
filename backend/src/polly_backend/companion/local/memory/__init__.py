"""The memory: what Polly learns from the sources the user turned on, kept in one encrypted file.

```
readers/   one reader per source the backend reads (Mail, Messages, Notes, Contacts, Folders)
snapshot   databases other apps write are copied into memory with SQLite's backup API first
skip       one-time codes, password resets and card numbers never enter the memory
store      memory.db (SQLCipher): items, chunks, entities, edges, facts, profiles, cursors
graph      entities merged by email, phone and name; edges; facts
build      the nightly build: read, triage, chunk, embed, extract, link, profile
search     vectors and the graph, cut to a budget
```"""
