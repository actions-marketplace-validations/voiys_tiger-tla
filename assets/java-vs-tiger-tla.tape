# Records assets/java-vs-tiger-tla.gif: Java TLC and tiger-tla (ttla) on the same spec.
# Run from a folder holding MCLamportMutex.tla, MCLamportMutex.cfg, and LamportMutex.tla
# (examples/tlaplus-examples/lamport_mutex) plus tla2tools.jar, with java and ttla
# on PATH:  vhs java-vs-tiger-tla.tape
Output java-vs-tiger-tla.gif

Set Shell "bash"
Set FontSize 14
Set Width 1480
Set Height 820
Set Padding 24
Set TypingSpeed 30ms
Set Theme "GitHub Dark"

Hide
Type "export PS1='$ ' TIMEFORMAT=$'\nwall time: %Rs' && clear"
Enter
Show

Type "time java -XX:+UseParallelGC -jar tla2tools.jar -workers auto -cleanup MCLamportMutex.tla"
Sleep 400ms
Enter
Wait@90s /^\$$/
Sleep 1500ms

Type "time ttla -workers auto MCLamportMutex.tla"
Sleep 400ms
Enter
Wait@30s /^\$$/
Sleep 4500ms
