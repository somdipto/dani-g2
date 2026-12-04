# Voice-over script (about 70 seconds)

The voiced video is demo/dani-g2-demo.mp4 (1080p). These lines are demo/voiceover.json, in order. The video says what is sample data and what is the live link.

1. This is Dani on G2. It lines up the actions that need my OK: Telegram, Gmail, calendar and files. This is sample data, not a real inbox. Watch the ring on the right: it counts what is waiting at each source.
2. Turn the dial and the ring rolls to a source. The queue narrows to just that one.
3. Open a draft and I see exactly what Dani will send. One click approves it, and the count drops.
4. Now Gmail. I approve one, and reject the other. Rejecting drops it and logs it.
5. Calendar, then Drive. This share fails on purpose in the simulator, so you can see the failure path. I retry from the glasses and it goes through.
6. When the queue is clear, the dial disappears. Receipts show what ran and what I rejected. Still sample data.
7. Now the desktop link. The app reads its queue from a backend on the local network. The header says live, not sample data. These are two test items I posted by hand. Approve goes back to the desktop, which only records it here. Nothing was sent.
8. If the token is wrong, or the desktop is off, the glasses say so in plain words and offer retry. Nothing runs without my click.
