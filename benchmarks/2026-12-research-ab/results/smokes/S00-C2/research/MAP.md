| ID | Area | Question | Finding | Status |
|---|---|---|---|---|
| RT-1 | Return type | What does fs.readFileSync return when no encoding is given? | Returns Buffer when encoding is null/omitted | COVERED U-1 |
| RT-2 | Return type | What does fs.readFileSync return when encoding is specified? | Returns string when encoding option is set | COVERED U-1 |
| RT-3 | UTF-8 option | How do you request UTF-8 text output? | Pass { encoding: 'utf8' } or the string 'utf8' as options | COVERED U-1 |
| RT-4 | Default value | What is the default value of the encoding option? | null | COVERED U-1 |