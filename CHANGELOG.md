# Changelog

## 2.109.1

- **iPhone webapp Search tab fix.** Fixed the Search tab going blank while Home or Your Library stayed highlighted on iPhone: tab highlight now updates immediately, view rendering is isolated so a bad local search entry or library/source edge case can never leave a blank screen, history/pending tab switching no longer drops or rebounds tab switches on delayed iOS `popstate` events, iOS tab switches skip WebKit opacity fade animations that could drop repaints, and the PWA service worker shell cache refreshes cleanly.

## 2.109.0

- **An early look at the new party planet.** A whole new world is being built: a planet you can walk for a long time, with eight lands, a town with houses and a stage, real grass, water, weather and light, and a map you turn from space. It isn't finished: many places are still empty and most games aren't there yet, so the planet you know stays as it is. To see it, start or join a party with `?planet=next` at the end of Axdio's address, for example `https://your-server/?planet=next`, and go to the planet. `?planet=old` goes back.
- The new planet needs a device with WebGL 2. It picks its picture quality by itself.
- The Docker image is about 105 MB bigger, because the new planet's textures and models are in it. They are kept in parts of their own, so later updates don't download them again unless they changed.

## 2.108.0

- **Song radio & endless queue with external discovery.** Starting song radio—or letting an album, single song, or search pick finish—now keeps playing infinitely with a balanced mix of your library and similar external music whenever a library source / downloader is active, using strict genre compatibility (e.g. Rock stays Rock instead of drifting into Rap).
- Playing a single song from Search no longer queues the rest of the search results with the same or similar title; it moves straight into different, highly similar music.
- **Listen to what your friends are playing.** Clicking a song or artist on a friend's profile, in Friend Activity, in Notes, or in Blend now fetches and plays it—whether it's an external track or in their personal library—or opens the artist's page instead of saying it isn't in your library.
- **iOS Search tab fix.** Fixed history, keyboard focus, viewport scroll, and WebKit compositing issues that could leave the Search tab blacked out and unresponsive on iOS.

## 2.107.0

- **Updates and restarts no longer end a listening party.** The queue, the votes, the chat, everyone's place on the planet, board games, pool and arena matches are all still there when the server is back.
- While the server is away the music plays on and you can keep walking around. A small line says "Reconnecting", then "Back again". What you write meanwhile is sent afterwards.
- Loading the page again brings you back to the planet where you stood: the same seat, table or instrument.
- When Axdio was updated, open pages offer to load the new version, and you come back to the same spot. Pages nobody is using do it by themselves.
- After a page is loaded again, the party's chat can be read right away.
- A restart takes about 5 seconds instead of up to 20 when people are listening.
- With this one update, a party that's already running keeps its people and its song, but its queue and games start fresh, and guests need a new link. From the next update on, everything stays.

## 2.106.1

- Stage: setting the sound delay is easier. Listen and tap on ten beats of the song; each tap shows how early or late it was, the notes step aside meanwhile (nothing counts as missed), and "Set to 0" undoes it.
- Stage: when someone seeks back, the notes there can be played again; seeking ahead or pausing no longer counts notes as missed. A song that jumped doesn't count as a best, and the results say why.

## 2.106.0

- A mic on the party planet's stage: sing along to the song at the front of the stage. Its notes follow the singing in the song (or the tune, when nobody sings), and the long ones are held, with a tail to hold down to its end. Everyone sees the singer take the mic and the light stay on while a note is held.
- Before a song starts on stage you see your best for it (on that instrument and difficulty), and "New best!" the moment you pass it.
- Gamepads: the lanes show their buttons once you press one.
- Four new stamps in the planet book for the band (On stage, Lead singer, In sync, Every note), and songs played on stage in its records.

## 2.105.0

- Playing together on the party planet's stage: everyone's notes fill one band meter (misses take some away), and when it's full the band is in sync for a while: double points, and the lights and sparks go wild for everyone. Each other player on a streak of 10 or more adds a quarter to your points. Who's playing, their streaks and the meter show above the notes, and the results show what the whole band scored.
- In front of the stage you see who's playing, on what, and how it's going, with a Cheer button (or C). It lights up after a big moment: cheering then gives the players an extra boost, and they hear the crowd.

## 2.104.0

- Splat Arena has a killcam: when you're out in search and destroy, you see the last few seconds again over the shoulder of whoever splatted you, slowed down for the shot. The splat that wins a match or a round is played back for everyone. Skip with Space, a click or the Skip button; turn it off in Settings.

## 2.103.0

- **A hot-air balloon on the party planet.** It waits on its own field past the game tables, burner ticking over. Climb into the basket (four seats) and every five minutes it rises and drifts slowly round the whole planet, over the tables, the fire, the record, the pond and the moon, through the clouds, and lands where it started. Up there the camera pulls back to show the planet below, and E (or the button) fires the burner: a roar, a flame, the balloon glows and lifts a little, and everyone sees and hears it. Its times are the same for everyone in the party, so the people in it ride along for everyone. Near the empty field it says when it's back.
- The party planet has a stage by the record, with drums, bass, guitar and keys. Step up to one and play along to the song the party is playing: the notes come from the song itself (its beat and the hits in each instrument's sound), so every song has its own, quiet parts are calmer and loud ones busier, and everybody gets the same notes. Easy, Normal and Hard; D F J K or the arrow keys, a gamepad, or tap the lanes. Results with stars at the end of each song, and your best for each song is kept.
- Everyone on the planet sees the band play in time with the music: the players move to their notes, the guitar and bass go with whoever plays them, a lamp over each player flashes with every hit, and big combos show over their heads. Cheering in front of the stage fills the players' power for a "big moment" with double points.
- "Sound delay" on the stage: tap along with the beat once if your headphones or speakers lag (Bluetooth), so hits are judged against what you hear.

## Axdio for Android 1.24.0

- Android: in a party where only the host controls playback, you can now vote to skip the song playing. Tap Skip next to play (or Next on the lock screen); once half the party voted, it's skipped. Tap again to take your vote back. The host sees how the vote stands and can turn voting off in the party's settings.

## 2.102.0

- Albums without cover art no longer all look the same grey square: each gets a cover of its own drawn from its name (colours and shapes, the same every time), and its page takes on that colour.

## 2.101.1

- Big libraries: picking artists you like and Release Radar answer about 10 times quicker (100 ms down to 5–10 ms on 50,000 songs), and the first Release Radar after a library change takes half as long. With nothing followed or played yet, Release Radar now starts from the artists you have the most songs of, not the first ones in the folder.

## 2.101.0

- **Vote to skip in parties.** Not your song? Press Skip next to it in the party queue (or Next in the player): once half the party voted, it's skipped for everyone, and the chat says so. Everyone sees how many votes there are, you can take yours back, and the host can turn it off in the party settings.

## 2.100.0

- **A planet book.** Everything you've found and done on the party planet in one book (B, or the book button at the top): 22 stamps to collect, each with a hint until you have it (first catch, the old boot, all ten golden notes, a falling star, streaks on the beat, beating a friend at the tables, a bird on your head, snowmen and more), the fish, and your records: best streak, biggest fish, your own stars in the sky, the hats from presents. A new stamp pops up the moment you earn it. With an account the book is kept on the server, so it follows you to your phone and back; guests keep theirs in the browser.
- Party planet: weather. Now and then a shower comes over, the same for everyone in the party: the clouds grey, the light goes soft, rain streaks down and splashes on the ground and the pond, and it patters. By day a rainbow follows, over towards the pond. In winter it brings flurries instead: the snow thickens and the wind drives it, then it eases off.
- Splat Arena: guns kick in a pattern of their own, the same every spray, so you can learn it and pull against it as in CS. The rifle climbs, then sways right and left; the submachine gun zigzags. When you let go your aim drifts back to where you held it, minus what you pulled yourself. Settings shows each pattern. Softer on touch and gamepad.

## Axdio for Android 1.23.1

- Music no longer stops for good when the connection drops or the server restarts. It plays on from where it was as soon as it can (at once when the phone is back online, and keeps trying for 5 minutes); a short drop isn't heard at all. A song that's gone or can't be played is skipped with a note, instead of the queue stopping there.

## 2.99.0

- Party chat: share a song. The note button next to the message box finds songs in your library (or shows the ones you play most); pick one and everyone sees it as a card with its cover and an Add button that puts it in the party queue. The card shows when it's up next or playing, or that it isn't in your library. Songs can also be sent from their menu: Send to the party chat.
- Android app: music no longer stops for good when the connection drops or the server restarts. It plays on from where it was as soon as it can (at once when the phone is back online, and keeps trying for 5 minutes); a short drop isn't heard at all. A song that's gone or can't be played is skipped with a note, instead of the queue stopping there.

## 2.98.0

- Splat Arena: a fourth place, Picnic Park. Clipped hedges with flowers, fruit crates, a picnic table, a wooden deck to climb and an apple tree, with bunting all round. Works in every mode.

## 2.97.0

- Party planet: at night an owl sits in the big tree with the swings (a snowy owl in winter). It watches you walk round the tree, blinks, bobs to the music and hoots now and then. Hoot to it (E) and it hoots a little tune: hoot it back in the same rhythm. Three right and it flies a round over your head and leaves you a feather.

## 2.96.0

- **Party chat shows who's typing.** "Ana is typing" with three dots appears under the last message while someone writes, and goes once they send or stop. Only that they type is shared, never what.
- Phone player: Crossfade (off to 12 seconds) and Gapless playback are now in Settings › Playback, as on the desktop.

## 2.95.2

- Servers where each listener has their own library: the player's check for library changes, Subsonic apps, Discover and Vibe answer quicker on big libraries (50,000 songs: the check 34 ms → 1 ms, browsing in Subsonic apps 34 ms → 3–6 ms). The genre picker is three times quicker.

## 2.95.1

- Big libraries: after a scan or a tag edit the library is ready about twice as quick (50,000 songs: 1 s → 0.55 s), and the server stalls less for others meanwhile.

## 2.95.0

- Buttons in the accent colour are easier to read: the text turns black when white would be too faint (the admin panel's default green, and teal or orange accents in the player and on shared pages).
- Admin panel: every setting is announced by its name and help text to screen readers, and clicking a setting's name puts the cursor in its box. Clearer focus outline on text boxes, a "Skip to the page" button for keyboard users, brighter grey text, bigger colour swatches, and checkboxes that no longer get squeezed on phones.

## 2.94.0

- Big libraries: Discover and Vibe Radio answer 5 to 8 times quicker (on 50,000 songs: Discover 0.4 s → 0.07 s, Vibe 0.7–0.9 s → 0.1 s), so the server doesn't stall for others meanwhile.
- **Gun game in Splat Arena.** A new mode: everyone for themselves, and every splat brings the next gun, two splats each, from the assault rifle down to the pistol. The last step is the hammer, and one bonk with it wins the game. Get bonked by a hammer and you go back a step. The bar at the top shows how far you and the leader are, and the feed tells everyone when somebody reaches the hammer. Bots play by the same rules.

## 2.93.1

- **The party planet's camera no longer gets stuck in things.** A lamp post, a tree or a friend between the camera and you goes see-through, and so does anything right in front of the lens. Near the big tree the camera stays under its crown instead of ending up inside the leaves.

## 2.93.0

- **@mentions in party chat.** Type @ and pick someone from the list (arrows and Enter, or tap). Their name stands out in the message, and they get a toast and an @ on the Chat tab when they aren't looking at the chat.
- **Swipe to reply** on phones: drag a party chat message to the right.
- Party chat: an update arriving while you type no longer moves the cursor to the end.

## 2.92.1

- Big libraries: after a scan, Release Radar, similar artists, share links and Subsonic apps are ready straight away instead of taking a second or two the first time (they're made again in the background, only the ones that are used). Discover no longer holds up songs that are starting to play while it gets ready.

## 2.92.0

- **Reply to a party chat message.** Tap a message and pick Reply (on a computer, the arrow beside it). Your answer shows a bit of the message it replies to; tap that to jump back to it. Esc lets you change your mind.
- Party chat: a message refused for being sent too fast goes back into the box instead of being lost, your own messages always scroll into view, and keyboard focus stays in the reaction picker when the chat updates.
- **Medals in Splat Arena.** Two splats close together, a streak without being splatted, a longshot, paying back whoever got you, ending somebody's streak, saving a teammate, a clutch in Search and destroy: a medal pops up with a little tune. Big streaks of the others show in the feed, and the end of the match lists what you earned.
- **Birds on the party planet.** From dawn to dusk little birds peck about the grass: robins and blue tits in winter, sparrows and goldfinches the rest of the year. Run at them and they fly up to the roof, the bench, the tent or a mushroom; stand still and they hop closer, and bob along to the music. Press E to scatter seeds and they come to eat, and if you keep still one may land on your head and ride along while you walk. Now and then a flock, or geese in a V, cross the sky.
- **Dance to the beat on the party planet.** Dance while the music plays and a ring shows the beat: press E or tap the ring as it closes. Keep it up and the streak shows: a glow at your feet, then sparkles, then a light from the sky that everyone sees. Dancing next to friends who are in the groove too, perfect steps count twice. Your best streak is kept.

## Axdio for Android 1.23.0

- The party planet's camera works in the app: take a picture (or a group picture with the timer), then save it to your phone's Pictures/Axdio folder or share it to any app. Needs Android 10 or later and Axdio 2.91 on your server.

## 2.91.0

- **Planet camera in the Android app.** The shutter and the group timer now work inside Axdio for Android (1.23 and later): pictures go into your phone's Pictures/Axdio folder, or straight to any app with Share.

## 2.90.1

- Party planet: a page left open from before an update no longer stops working on the planet when it meets a game table it doesn't know, like the new four in a row.

## 2.90.0

- **React to party chat messages.** Tap a message (or the smiley beside it on a computer) and pick a reaction; double-tap for a heart. Everyone sees who reacted, and pressing the same reaction again takes it back.
- **No taste quiz over a party invite.** A new account opening a party link goes straight to the party; the music questions wait for the next visit.

## 2.89.0

- **Four in a row on the party planet.** A new frame stands behind the pool table. Sit down on either side, tap a column (or use the arrow keys and Enter) and the disc drops and bounces into place. Four of yours in a line, across, up or slanting, wins. When a new game starts, the old discs fall out of the bottom.
- **Shooting stars on the party planet.** From dusk to dawn they cross the sky now and then, and every so often there's a meteor shower. Everyone at the party sees them at the same moment.
- Sometimes one falls all the way down, close to you, and lies there glowing. Catch it (E) and it flies back up to become a star of your own: it stays in your sky, and your stars close together join up into a shape.

## 2.88.0

- **A radar in Splat Arena.** A round map in the corner turns with you and shows the walls around you, where your teammates are and which way they look, and a red dot where a foe just fired. In search and destroy it shows A, B and the glitter bomb, and in zombies the sleepyheads close by. It can be turned off in the match menu.
- **Sing along on laptops.** On windows 1440 px wide or narrower the Sing along button had no room in the player bar, so karaoke couldn't be opened at all. It's now in the lyrics view, in full screen, and on Alt K.

## 2.87.1

- **Faster with big libraries.** On a server with 50,000 songs, Release Radar, similar artists, Vibe Radio and Discover answer 2 to 6 times faster after the library changes. Saving the library is 4 times quicker, and other requests no longer wait up to 3 seconds while it is saved and sorted.

## 2.87.0

- **The listening party is back on laptops.** In desktop windows up to 1440 pixels wide, the party button was hidden, so there was no way to start a party, open its chat or get to the party planet. It now sits in the top bar, next to Friend Activity.
- The party button shows how many new chat messages you have while the party panel is closed.
- Web addresses in the party chat are links now.

## 2.86.0

- **A friendlier jukebox page for guests.** Song pictures now show for guests on servers that need people to sign in (they used to be blank). Search finds songs whatever order you type the words in, like "queen bohemian".
- Your own songs are marked "added by you", the song that plays next is marked, and search results say when a song is already queued. Tap your name to change it right there.
- Upvoting with a keyboard or screen reader works properly: buttons say what they do, focus no longer jumps away every few seconds, and the search box has a label. When the host ends the jukebox, the page says so and stops asking.
- TV mode: the hint at the bottom is easier to read.

## 2.85.0

- **Group pictures on the party planet.** The camera has a self-timer: press the clock (or T) and it takes the picture in five seconds. Everyone close by gets the countdown too, turns to your camera and cheers as it goes off.
- Friends further away see a note to join your picture. Tap it and you walk over to stand next to the photographer.

## 2.84.1

- **Sturdier server.** About 25 places, among them signing in, signing up, syncing and the jukebox, answered with a server error when an app or script sent a request in an unexpected shape. They now give a plain answer instead.

## 2.84.0

- **A camera on the party planet.** Press P, or the camera button at the top. Light a sparkler and drag across the picture to write with light. The sparkler goes where your finger or mouse is, and your avatar turns to face the camera. What you write stays in the air while the camera is out, and friends on the planet see you writing.
- The round button (or Enter) takes the picture. Save it, or share it from a phone. Clear wipes what you wrote. In the Android app you can write, but not save the picture yet.

## 2.83.0

- **The jukebox QR code works.** It had been showing as a plain black square, so guests couldn't scan it.
- **TV mode's resting screen shows the jukebox.** While a jukebox is running, its QR code and code stay on the resting screen, so guests can still add songs. It shows the next song a guest picked and who picked it, and "Picked by" under the song when it plays.

## 2.82.0

- **Sparklers on the party planet.** Take one from the tin next to the firework crate, press N, or pick Sparkler with the dances. Hold it up and it draws loops of light on the beat. Dance or walk with it to draw bigger shapes. Everyone in the party sees it.
- Stand next to a friend who has one and you can light yours from theirs. Bring two lit sparklers together for a golden flash, and both burn longer.
- A sparkler burns for about 45 seconds. Press N again to put it out.

## 2.81.0

- **TV mode has a resting screen.** After a minute without the remote, the buttons fade away and a large picture of the song appears with the time and the line being sung. It moves a little now and then so it doesn't mark the TV screen. Any key, a tap or moving the mouse brings the buttons back, and that first press does nothing else. To turn it off, open `/tv?idle=0`. To change the wait, use `/tv?idle=` and a number of seconds.
- TV mode lyrics work again. They had been showing numbers instead of words, and the line being sung was never highlighted.

## 2.80.0

- **Fireworks on the party planet.** Press K, pick Firework with the dances, or use the crate by the campfire to send a rocket up. Everyone in the party sees it. There are six kinds, including rings, golden willows, crackling crossettes and hearts, and they light up the ground when they burst.
- Rockets burst on the beat of the song, so when friends send theirs up at about the same moment they go off together and get a golden crown.
- On New Year's Eve a countdown runs on the planet, and at midnight (on your own clock) the sky fills with fireworks.

## 2.79.0

- **Link previews for everything.** When you share a song, album or artist that has no cover art, the preview in chats and social apps now shows a picture in your server's colour with a music note (or a person, for artists) instead of no picture at all.

## 2.78.0

- **Snow angels.** In winter, lie back in the snow on the party planet (press V, or Snow angel with the dances) and sweep your arms and legs: an angel is left in the snow when you get up, and everyone sees it. It fades after a couple of minutes.
- Make one next to a friend at the same time and you get an angel choir.

## 2.77.1

- Shared song, album and artist pages: songs and albums without cover art show a music note there too (they showed a person), and an artist without a photo shows a person instead of a note.
- Shared EP pages say "About this EP", not "About this ep".
- On a phone, long details on shared pages (like "FLAC · Lossless") wrap instead of being cut off, and the arrows that open a song in a list are easier to tap.

## 2.77.0

- **Skate on the frozen pond.** In winter the pond on the party planet is frozen. Walk onto the ice and you glide: push off to speed up, let go and you keep sliding, bump into something and you bounce off. Skaters leave white lines on the ice, and a jump on the ice is a spin. The stepping stones still play their notes as you skate over them.
- Fish through the ice: stand on the frozen pond and press E, and a hole opens where your line goes in. It freezes over again a while after.

## 2.76.0

- **TV mode works with a remote.** The arrow keys and a TV remote's D-pad now move between the buttons, the player and the Quick Play row (they did nothing before), OK plays what you're on, and Back closes the jukebox window. Play/pause on a remote or keyboard works too. Up and down go row by row and come back to where you were.
- TV mode looks better: proper icons for the player buttons, art (or a coloured tile) on every Quick Play card, a calm placeholder before anything plays, and a layout that fits TVs whose browser shows a small screen (960×540) without the row at the bottom covering the buttons. On a phone it fits too.
- Songs and albums without cover art now show a music note instead of a person.

## 2.75.0

- **Build snowmen together on the party planet.** In winter, press R (or the new snowman button) and a little snowball appears in front of you. Walk and it rolls along, growing and leaving a track in the snow; a big one slows you down. Press E to leave it, or to put it on top of another one that's at least as big. Three on top of each other make a snowman, with a face, a scarf and sometimes a hat. Everyone at the party sees the balls being rolled and the snowmen built, and they stay for as long as the party does.

## 2.74.0

- **The phone player works with a keyboard.** On a tablet or phone with a keyboard, Tab now reaches the album cards, the tiles at the top of Home, the cards under them, song rows and settings rows, and Enter or Space opens or plays them. A page you open this way puts you on its title, and going back puts you where you were. Screen readers hear them as links and buttons, and the settings switches say whether they're on.
- Fixed: on the computer, the Release Radar card on Home showed as loose text under the other cards. It's a proper card again, on phones too.
- On phones, "Good afternoon" at the top of Home fits again instead of ending in "…".

## 2.73.1

- **Nothing floats on the party planet any more.** The stepping stones to the house door no longer hover over the ground with a dark edge underneath. The same was true, a little less, for the corners of the house and its foundation stones, the front of the tent at the camp, and the arch, workbench, targets and paint splats at the Splat Arena: they all sit on the ground now.

## 2.73.0

- **Footprints in the snow.** On the winter planet everyone leaves a trail as they walk, and two prints where they land from a jump. The falling snow fills them in again after a while. Your own steps crunch softly.
- **A snow hare.** A white hare hops about the winter planet, leaving hare tracks you can follow. Run at it and it bolts; walk up to it quietly and press E to pet it, and it follows you around for a while.

## 2.72.0

- **Presents on the party planet.** Every day of winter, six presents are hidden around the planet, in the same places for everyone in the party. Listen for the bells as you get close, and press E to open one. Some hold a winter hat for your avatar: a bobble hat, a Santa hat, earmuffs and antlers with a glowing nose. The others hold fireworks, flowers, glitter or a tune.
- **Winter on the party planet.** Until the sixth of January, snow falls and lies on the roofs, the trees and the grass. Lights hang on the house and in the big tree, with a star on top, and a snowman stands by the record. Press G, or the snowball button, to throw a snowball: it finds whoever you face, and everyone sees it land. Help (?) turns the snow off.
- **Fishing on the party planet.** A wooden jetty reaches into the pond. Press E there, on a stone or anywhere on the bank to cast, and reel in when the float goes under (on the beat, while music plays). Twelve kinds to catch, some only in the morning, the evening, at night or while music plays, and one very rare. Everyone sees what you pull out, and your fish book (B) keeps what you've caught and the biggest of each.
- Fixed: on phones, the counters at the top of the planet pushed the Help and Leave buttons off the screen. They have a row of their own now, under the buttons.

## 2.71.0

- **Splat Arena says how it ended.** A match closes with Game Won or Game Lost, the score, and a countdown to what comes next. The results used to close the moment they opened, which looked like a freeze.
- **Crouch is Z, and Shift only slides.** Without a mouse, C aims.
- **The mouse stays caught.** If it ever comes loose, the game keeps asking for it back, and any key or click catches it. The mouse's side buttons no longer leave the page, and very fast flicks count.
- **The party's music in the arena.** Press L to like the song and M to add one to the queue without leaving the match, or use the buttons at the top. The music steps back a little during a match and swells for the result.
- **Volume on the planet.** The speaker button opens sliders for the music, the planet, the arena and the guns, which are in the match menu too. - and + change the music, also in the middle of a match. On iPhones and in the Android app, the device's buttons set the music.
- Fixed: walking on the planet turns into a run again after a moment.

## 2.70.0

- **Splat Arena is fast now.** Running straight on becomes a sprint, and crouching out of a sprint is a slide. Jump out of the slide to keep the speed. The view widens and leans along. Aiming, reloading, changing guns and coming back are quicker, the rifle fires faster, and bots and zombies keep up. Matches go to more splats to make up for it.
- **Real gun sounds.** Every gun is a recording of a real one, close up and from farther off with its echo: an AR-15, a 9 mm Carl Gustav, a Benelli Nova, a Tikka T3 and a Walther PPQ. Bolts, magazines, shells and casings are recordings too. Where they come from is in `web/app/sounds/CREDITS.md`.
- Fixed: aiming down the sights fell back to the hip as soon as the mouse moved.

## 2.69.0

- **Splat Arena keeps the mouse.** It's caught when a match starts and again after the menu. If the browser says no for a moment, as Chrome does right after Esc, the game asks again and shows "Click to aim with the mouse". One refusal used to leave you turning at the edge of the screen for the rest of the visit. In the Windows app this needs Axdio for Windows 1.4.3.
- Where the mouse can't be caught, turning gets faster toward the sides, and moving back to the middle no longer turns you back.
- **New gun sounds.** Every gun has a crack, a blast and a punch of its own, and an echo that carries across the map. Magazines, bolts, the shotgun's pump, shells and casings are heard too, and hits tick, with a "dink" for headshots.
- Fixed: a movement key let go while Ctrl was down stayed pressed.
- Fixed: two library changes within the same millisecond could count as one, so a player could miss the second until the next change.

## Axdio for Windows 1.4.3

- The party planet's shooter can keep the mouse in the game, so turning works as it should.

## 2.68.0

- **Splat Arena, a first-person paint shooter on the party planet.** Go through the balloon arch and pick team deathmatch, free for all, search and destroy or zombies, in Candy Court, the Toy Room or the Snow Fort. Play against each other, against bots, or together against bots, up to five a side. Guests can play too.
- An assault rifle, a submachine gun, a pump shotgun, a sniper rifle and a pistol, modeled down to the moving bolt and the engraving. They shoot paint. There are water balloons and a toy hammer as well.
- Bots take cover, reload, throw balloons and go for the glitter bomb, on easy, normal or hard. Zombie waves get harder, and teammates can help each other up.
- It works with mouse and keyboard, the keyboard alone, a gamepad, or two thumbs on a phone with optional auto-fire. In the Windows app the mouse isn't captured: moving it looks around, and at the edge of the screen you keep turning.

## 2.67.0

- **Games on the party planet.** Three tables stand in a clearing of their own: tic-tac-toe, chess and pool. Walk up and press E, or tap a table, and the camera goes over the board. Two people play, guests too, and everyone else on the planet sees it live or watches from close up. Alone, you move for both sides until someone sits down opposite. The server checks every move.
- Chess has all the rules, with castling, en passant, promotion and draws. Pool is 8-ball, with fouls, spin and a line that shows where the balls will go. All three work with a mouse, a finger or the keyboard.
- Fixed: a chat message or reaction on the planet gave an error ("AX.Planet.heard is not a function") instead of showing over whoever sent it.

## 2.66.0

- **Party guests can chat.** Opening the invite link is enough, and the chat stays end-to-end encrypted: the guest's browser makes keys for the visit, and people in the party pass the chat key on to them. The server can't read any of it. Like anyone who joins later, guests can read what was said earlier in the party. Needs HTTPS.
- A guest who was removed from a party is told so, instead of that the party has ended.

## 2.65.0

- **Party links work without an account.** Whoever opens one types a name and lands on the planet with the music playing, also on servers that ask people to sign in. Guests hear what the party plays and can walk around, dance and react. They can't browse the library, add or control music, or read the chat, and the host can remove them. When nobody with an account is left, the party ends. Turn it off with **Guests in listening parties** in the admin panel.
- **A link from the planet leads to the planet,** and so does any party link while somebody is on it. The planet has an invite button at the top.
- A link to a party that's over says so.
- **The planet's music comes from the speakers.** Walk away and it gets quieter and duller, with more echo, but never silent. The planet's help has a switch for it. Not in browsers on iPhone and iPad.

## Axdio for Android 1.22.0

- On the party planet, the music fades and echoes as you walk away from the speakers. The planet's help has a switch for it (needs Axdio 2.65 on your server).

## Axdio for Windows 1.4.2

- The update screen says when you're up to date. A quick answer used to be replaced by "Checking for a new version", which then stayed there.
- A light along the bottom shows that it's checking, and it says so when the connection is slow. After 25 seconds without an answer it tells you, and you can try again.

## 2.64.1

- **Everyone in a listening party hears every song,** also the ones that aren't in their own library. They stay out of it unless you like them, and the rest of the host's library isn't shown to guests.
- Similar music at the end of the queue comes from the host's library, so a party goes on also when its guests have other music.

## Axdio for Android 1.21.1

- In a listening party you now hear songs that aren't in your own library, instead of silence. They're yours to hear while you're in the party, and join your library only when you like them (needs Axdio 2.64.1 on your server).

## 2.64.0

- **Listening parties keep going.** When the queue runs out, songs like the ones people picked last play on. They're songs everyone in the party has in their library, and External songs when those are allowed in parties. What people add plays first, and the host can turn it off with **Keep the music going**.
- **Parties no longer pause themselves.** With your account open on two devices, both joined the party and kept pausing each other. On slow connections the player no longer stops again and again to catch up, and a song that couldn't be loaded is tried again.
- **Playlists can't be overwritten by an old copy any more.** Only what you changed is sent, and the server adds it to what's there, so a device that was offline or out of date can't remove songs or playlists added elsewhere. Changes made offline are kept until they're saved.
- The party planet's buttons keep clear of the phone's own bars in Axdio for Android.

## Axdio for Android 1.21.0

- The party planet's buttons keep clear of the phone's status bar, navigation buttons and camera hole.
- When a song in a listening party can't be loaded, the app tries again and comes back in where the party is by then.
- The party's queue shows which songs are similar music, and the host can turn that off (needs Axdio 2.64 on your server).

## 2.63.1

- Starting or joining another listening party while something was still being sent to the last one no longer stops the player from following the new one until it's reloaded.

## 2.63.0

- **The planet, rebuilt in high detail.** Real grass that parts as you walk through it, leafy trees, a stone path, rippling water with koi, wood, wool and stone you can almost feel, soft shadows, glowing lights, northern lights and ringed planets in the sky. The avatars have finer shapes, shining eyes, and shoes with laces.
- **Easier to get around.** The camera follows you and swings round behind you by itself, and rises over things that are in the way. You speed up into a run when you keep going, walk around things on the way to where you tapped, and the thumb stick has more room and follows your thumb.
- **Like the song that's playing** from the planet, with the heart next to it or L.
- **The party chat, all of it.** The chat button opens everything said since the party began, with a count of what you haven't seen. The party panel shows it too, also to people who join later (as far as they have the key). Enter still says something quickly.
- **Picture quality** is in the planet's help: Automatic, Finest, Balanced or Light.
- Stepping stones no longer lie on top of each other in front of the house.
- The planet's buttons keep clear of the window's own buttons in Axdio for Windows.

## Axdio for Windows 1.4.1

- The minimise, maximise and close buttons float over the party planet's sky instead of covering its buttons.

## Axdio for Android 1.20.0

- **Listening parties.** Start one with what's playing, or join with a code, an invite link or from your friends' parties. Your phone stays in step with everyone else, and the notification, headphones and car buttons control the party when you're allowed to. There's the shared queue, reactions, the end-to-end encrypted chat, who's here, and the host's settings.
- **The party planet.** Walk, dance and hang out on it from your phone, while the music keeps coming from the app (needs Axdio 2.63 on your server).

## 2.62.0

- **The party planet.** A listening party now has a place: a tiny round 3D world where everyone hears the same song
  at the same moment. Walk all the way around it, dance on the record that's playing (its cover in the middle, the
  lights and trees moving to the beat), sit by the fire or on the moon, swing, bounce on mushrooms, play the pond's
  stones like a piano, send up wishing lanterns, high five each other and look for ten golden notes. Reactions and
  the party's end-to-end encrypted chat show over whoever they're from. The sky is your own time of day. Open it from
  the listening party panel with **Visit the planet**.
- **Make yourself.** Everyone has an avatar: a person, cat, bunny, bear, fox, frog, axolotl or chick, with hair,
  faces, outfits, hats and extras to choose from. It's kept with your account.
- WASD or the arrow keys walk, Space jumps, E does what's next to you, 1 to 6 dance. On phones and tablets there's a
  thumb stick, or tap where to go. Admins can turn the planet off in the settings.

## Axdio for Windows 1.4.0

- **The house is there from the start.** With a server that takes a moment to answer, the app opens on the new opening picture right away, instead of showing no window until the page arrives.

## Axdio for Android 1.19.0

- **A new way in.** Opening the app shows a small house in a valley, under your own time of day. Its windows light up as your music gets ready, then the door opens. Tap to go straight in. Opening the app on the player or a chat skips it.

## 2.61.0

- **Opening Axdio is part of the story.** The terminal that showed while Axdio started is gone. Now there's the valley from the update screen, with a sky for your hour: northern lights and fireflies at night, sunrise, day and dusk. A window lights for each thing that's really ready, your server, your library, your account, then the door opens and you go in. It's on computers, phones, tablets and the TV page. For people who prefer less motion, it stays still.
- **iPhone and iPad launch pictures match.** Players added to the Home Screen from now on launch into the same valley.

## Axdio for Windows 1.3.0

- **Updating feels like coming home.** A full-screen, animated update screen: it starts under the northern lights and travels to a small house, whose lights come on as the download arrives. It tells what's new along the way, dawn breaks when the update is ready, and you step inside to install it. Your music keeps playing until then, and one click picks up the same song after the restart.
- **Check for updates whenever you like.** Press Ctrl+Shift+U, or use Settings, your account menu or the tray. Updates still arrive by themselves and install when you quit, if you'd rather not think about them.
- **It says when something goes wrong.** No connection, or an update that didn't finish, is explained with a way to try again. The portable app, which can't update itself, now tells you when there's a newer one.

## 2.60.0

- **Update from the player in the Windows app.** With Axdio for Windows 1.3 or newer, a version waiting to be installed shows as "Update" in the top bar. Settings → Connections and the account menu can look for one.

## Axdio for Windows 1.2.2

- **A sharp logo.** The app, taskbar and tray icons are made from the new vector logo.

## Axdio for Android 1.18.1

- **A sharp logo.** The launcher icon uses the new vector logo, also as a themed (one-colour) icon.

## 2.59.4

- **A sharp logo everywhere.** The icons were made from a grainy picture and shrunk for each size. The logo is now drawn as a vector, the same design, and every size is made from it: the browser tab, the Home Screen, the player, the admin panel, shared links and the README. The Windows and Android apps get it with their next versions. An iPhone or iPad keeps the old Home Screen icon until Axdio is added to it again.

## 2.59.3

- **Liked Songs shows all your songs again.** It could open with only a few of them and stay that way until the library next changed, sometimes hours later. The server kept one compressed copy of the library for every account, so a listener could get an old copy of theirs, without most of their liked songs in it. Each listener now gets their own, always up to date.
- **Listeners no longer get each other's library.** The same shared copy could send one account the song, artist and album names in another account's library.
- **A device that's behind can't remove your likes.** Each like used to send that device's whole list, which replaced the one on the server, so an old list could delete newer likes for good. The web player now sends only what you liked or unliked, and keeps it on the device until the server has it. From older players and the Android app, which still send whole lists, removals that look out of date are ignored; that includes unliking more than five songs at once.
- **A missed answer while opening is asked for again.** When the account or library can't be read, the player tries again until it can, instead of staying on its old saved copy.
- **Songs in a folder that can't be read stay in the library.** A network share that drops out for a moment during a scan no longer takes its songs away.

## 2.59.2

- **Messages fit on an iPad.** With Friend Activity open, a chat was squeezed into a strip a letter or two wide. When the Messages panel is too narrow for the list and a chat side by side, it now shows one at a time, with a back arrow to the list. Narrow desktop windows get the same.
- **The top of a chat and the message box stay inside the panel.** The security code button no longer covers the name, long names are cut off with "…", and the send button is always in view.
- **Turning the iPad keeps your place.** A chat at its newest message stays there when the screen turns or a side panel opens. If you had scrolled up, it doesn't jump to the bottom.

## 2.59.1

- **Start song radio for songs you haven't got.** The menu of a song from a library source, on desktop and mobile, can now start a radio from it. The song plays at once, and songs like it follow as the source's own radio finds them, mixed with the ones from your library that fit. Where you already have a song, your copy plays.
- **A song radio keeps finding new songs.** With a source that has a radio, it asks for more songs like the ones it has played, nearest the first song first, also when it started from a song in your library. Songs come back only once the source has nothing new.
- **Songs you haven't got stay in the queue after a reload.** They used to drop out. The song playing and the ones around it now come back, and a list with the same song in it twice carries on from the right place.

## 2.59.0

- **Start song radio.** A song's menu, on desktop and mobile, can now start a radio from it: the song plays, and an endless run of songs like it follows. Songs are chosen from your library by artist (the song's own, then similar artists from ListenBrainz and Deezer, then artists linked by featured credits and compilations), by genre (a rare shared genre counts more than a broad one like Pop) and by how near their year is. Songs without a similar artist or a strongly shared genre stay out.
- The radio adds more songs when about five are left, and carries on after the player is reloaded. Songs come back only once everything like the first one has played. With a library source that has a radio, its similar songs are mixed in. "Go to song radio" still opens the song's radio as a list.

## 2.58.11

- **Artist radio finds similar artists for smaller artists too.** Besides ListenBrainz (and Last.fm with a key), the server now asks Deezer for an artist's related artists. Deezer needs no key and knows many artists ListenBrainz has few listens for. Only the names of artists on your server are sent. The setting is now called "Similar artists from ListenBrainz and Deezer (radios, smart playlists)".
- **An empty answer is asked again after an hour.** It used to be kept for a week, so an artist that wasn't found once had a radio without similar artists all week.
- **Broad genres don't pick a radio's artists.** When no similar artists are in your library, the radio goes by genre. In a library of 40 or more artists, a genre more than one artist in eight has (like Pop) no longer counts, so a piano artist tagged Pop gets artists from their rarer genres instead of all your pop.

## 2.58.10

- **Artist radio no longer brings in the artists you play most.** When ListenBrainz and Last.fm don't know an artist, the radio used the server's own idea of related artists, which counts any artists a listener plays a lot as related: a quiet piano artist's radio got phonk because you play both. It now goes by featured credits, compilations and genre instead.
- **Genres match more closely.** A genre shared by two artists counts more the rarer it is in your library, and by how much of each artist's music has it. A tag most of your artists have (a broad "Electronic") no longer makes two artists alike on its own. Artists whose songs have no genre tag get a radio of mostly their own songs.

## 2.58.9

- **Artist radio plays artists like the one you started from.** An artist's radio (and a song's) now asks the server which artists are like them, from ListenBrainz and Last.fm when the similar artists lookup is on (as smart playlists' "artists like" rule does), else from what the server relates. When those don't fill it, it adds artists who share the artist's genres. It no longer fills up with the artists you play most, so an orchestral artist's radio isn't topped up with rock or pop. "Fans also like" on artist pages uses the same artists.
- Only artists on your server are looked up. The first radio of an artist can take a few seconds to find them, and it fills in when they come.

## 2.58.8

- **One count for Liked Songs.** The library list, your profile and the "add to" pickers now count Liked Songs the way the page does: the songs it shows, including songs you liked from search before getting them. Likes of songs no longer on the server aren't counted, so the numbers agree.
- **Liking a song you haven't got updates straight away.** Liked Songs and its count follow at once, as they do for songs in your library, and the message says "Added to Liked Songs" (they're listed there already).

## 2.58.7

- **Liked Songs shows every song you liked.** Songs you liked or put in a playlist are now always in your own library, so Liked Songs shows them all instead of only a few while still counting the rest. Likes from before each listener had their own library, stars from Subsonic apps and songs brought in by an import were left out before. They join your library when your player next opens, and for every account when the server starts. A song you like can still be someone else's too: nothing is taken from them.
- **Colab AI (optional).** `tools/colab-ai` has a plugin and a Google Colab notebook that use a Colab GPU to tag your library (sound, mood, BPM, key, energy) for For You, Deep Cuts, Flow From Now Playing and Similar vibe, and to build playlists while the notebook runs. Nothing changes unless you install it; see its README.

## 2.58.6

- **A tidier account menu.** The menu under your picture now lists Profile, Switch profile, Friends and Settings, with everything else in two submenus: **Explore** (Radio, Podcasts, Discover, Release Radar, Axdio Daily, Vibe Tuner, your stats, Rewind, Achievements, Friends Chart, Time capsule and plugins) and **Listen on** (Car Mode, TV / Couch Mode, the living-room jukebox, the mobile site and Switch server). Messages, Downloads and Recently played keep their buttons in the top bar; Music taste and Keyboard shortcuts are in Settings.
- **Settings in sections.** On a computer, Settings lists its sections on the left (Account, Playback, Audio, Appearance, Privacy & social, Connections, Devices & storage, Plugins, About) and shows one at a time, with related settings grouped in cards. On a narrow window the sections become tabs across the top. On the mobile site, Settings is a short list of the same sections (plus Listening modes), each opening a page of its own.
- The mobile profile page has three buttons: Edit profile, Friends and Settings.

## 2.58.5

- An artist's page from a library source shows "57,174 followers" (SoundCloud, Audius) or a Bandcamp artist's town as it is, instead of adding "subscribers" after it. YouTube Music's counts still read "3.04M subscribers".

## 2.58.4

- **A player never shows another account's library.** The library the server sends now says whose it is, and the player checks it against who's signed in: a saved copy, or one read while the account was changing, that belongs to someone else is thrown away and read again, and when the server and the player still disagree the player shows an empty library rather than another account's.
- **Signed out means signed out, whatever the browser's cookie says.** The player always tells the server which account it's using (none when signed out), so a signed-out tab no longer gets the library of an account signed in in another tab or the admin panel of the same browser.
- **Tabs follow a sign-in or sign-out in another tab.** Signing in as someone else in one tab reloads the player's other tabs as that account, instead of leaving them running as the old one and mixing the two.

## 2.58.3

- **Songs given to you show up straight away.** When an admin gives songs to a listener, the Downloader hands out what they asked for, or a song is shared, unshared or moved, the players that listener has open now reload their library at once. Before, a player that was already open kept showing the library as it was until a full reload, so songs given to you could look missing (Liked Songs showed 0 songs).
- **After Get, the songs appear when they arrive again.** The player's check for newly arrived songs had been broken since 2.43 (a mistake in a speed-up), so songs you got only showed after a reload.

## 2.58.2

- **Signing out really signs out.** The player now tells the server, so the browser stops being your account there (before, the session cookie stayed yours, and a signed-out page or the next account signed in on the same browser could still be sent your library). The token that device signed in with stops working too.
- **The player keeps a copy of the library per account.** Signing out or into another account loads that account's own library at once, instead of showing the last one's music until the next reload.
- **Nothing is shared unless someone searches for it.** Once anyone owns a song, music nobody owns is nobody's, even while the Downloader is still starting up or its source is switched off (before, it fell back to everyone's). A new account starts with an empty library; someone signed out sees only what an admin shared with everyone.
- **Home when signed out, or while your library is small:** new releases, two genres picked at random and a list of songs to try, from the external source (YouTube Music with the Downloader), new every hour. Never another listener's music.
- Subsonic apps see only their listener's own library. The daily song game only picks songs everyone has (shared with everyone, or in two or more listeners' libraries). The genre list in **Pick your taste** comes from your own library.

## 2.58.1

- **Start fresh: nothing is everyone's.** New setting **Music nobody owns is everyone's**, off by default: a song nobody has got, liked or played is in nobody's library. Listeners find it by searching (the Downloader marks songs that are on the server), and it's theirs once they get, like or play it. **Admin → Maintenance → Who has what → Start fresh** gives every song to whoever has played, liked or kept it (history and Rewind's log) and leaves the rest as nobody's. Without a library source that can Get songs, music nobody owns stays everyone's, so it can always be reached.
- **Playing a song puts it in your library**, as getting and liking it do.
- **Share with everyone** now marks songs as everyone's for good (whatever the setting), and **Stop sharing** undoes it. Getting, liking or playing a song that's everyone's no longer makes it yours alone.

## 2.58.0

- **Each listener has their own library.** Songs a listener brings in (with the Downloader, or **Get** on any library source) are in their library only: their artists and albums, home, mixes, smart playlists, Discover, Vibe, taste picks, radio and autoplay. Nobody else is played them. Music that was in the folder already is everyone's. Two listeners who get the same song both have it, and someone else's song joins your library when you get it too, like it, or add it to a playlist (Get on a song that's already on the server adds it at once, without downloading it again). On by default: **Admin → Maintenance → Library scanning → Each listener has their own library**.
  - **Autoplay stays with your taste.** When a list ends, autoplay plays songs like the last one from *your* library (the same and related artists, then the artists you play most), never random songs from the whole server, and fills up with similar songs from the library sources' radio (the Downloader's YouTube Music), one after every two of yours, or all of it when your library has nothing close.
  - **Who has what** (Admin → Maintenance): see how many songs each listener has of their own, give an artist or folder to a listener, share it with everyone, or **Sort by who listens** to give songs downloaded before 2.58 to the listeners who liked them, have them in a playlist or played them three times.
  - Plugins: `api.acting_for(user)`, `api.claim(rels, user)` and `api.visible_to(rel, user)` (PLUGINS.md, "Each listener's own library"). The Downloader saves songs for the listener who asked for them.

## 2.57.3

- **Public welcome & app overview on private servers (Google OAuth Branding compliance).** Private servers (`require_login`) now show a full public app overview alongside the sign-in form—displaying the server's name, new **AX** logo, tagline, feature summary, YouTube Music / Spotify OAuth data usage note, and clickable links to `/about`, `/privacy` and `/terms` without requiring login. Added a server-rendered public **`/about`** page (accessible even in private-server or maintenance mode, and listed under **Admin → Features → Connected music accounts**) plus semantic `<noscript>` metadata on `/` so both human reviewers and automated crawlers can verify the app without signing in.

## 2.57.2

- **New Axdio AX logo.** Replaced the default music-note icon across the web player, admin panel, share pages, default `/favicon.ico`, PWA/Home Screen icons, Windows app & tray icons, and Android adaptive launcher icons with the new geometric **AX** monogram.

## 2.57.1

- **Built-in Privacy Policy (`/privacy`) and Terms of Service (`/terms`).** Every Axdio server now serves clean, branded Privacy Policy and Terms of Service pages (with `/privacy-policy`, `/terms-of-service` and `/tos` redirects) that stay publicly accessible even on private servers or during maintenance, ready for Google and Spotify OAuth branding. Includes Google API Services User Data Policy (Limited Use) disclosures, an optional **Administrator contact email** field under **Admin → General**, copyable `/privacy` and `/terms` links under **Admin → Features → Connected music accounts**, and links under **Settings → About** on desktop and mobile.

## 2.57.0

- **Connected music accounts (Spotify, YouTube Music, Last.fm & ListenBrainz).** Link your external music accounts under **Settings → Other apps → Connected music accounts** (or from **+ → Import from Spotify / YouTube Music**) to browse your public, unlisted and **private** playlists and **Liked Songs**, preview matched vs. missing tracks against your library, and batch-import selected playlists into Axdio (including optionally adding matched Liked Songs directly to Axdio's Liked Songs).
  - **Spotify** and **YouTube Music (Google)** use OAuth 2.0 (admins add Client ID & Secret under **Admin → Features → Connected music accounts**, with copyable redirect URIs).
  - **YouTube Music (Browser cookies)** works per listener with no Google Cloud setup — paste your `Cookie` header, DevTools Request Headers, cURL command or `cookies.txt` from `music.youtube.com` to unlock private playlists, Liked Songs and **live YouTube Music listening history**. Stored tokens and cookies are encrypted at rest and excluded from account data exports.
  - **Live listening history & Google Takeout import.** Under **Your stats → Bring your listening history** (and directly inside Connected music accounts), pull recent plays from Spotify (last 50 via API), live YouTube Music history (via cookies), and up to 5,000 recent plays from connected **Last.fm** or **ListenBrainz** accounts (plus ListenBrainz playlists). **YouTube Music Google Takeout** (`watch-history.json` or `.zip`) is now supported in file upload imports as well.

## Axdio for Android 1.18.0

- **Note to Self (encrypted self-messages) in the Android app.** Open **Note to Self** from the bookmark button in Messages, from the empty state, or at the top of **New message** (works even before you add friends). Messages, photos, videos and voice notes are end-to-end encrypted with your own account keys and sync across your web and Android devices. You can also pick **Note to Self** in Android's **Share → Axdio → Send to…** sheet to privately save links, photos, videos or audio from other apps. Requires Axdio server 2.56.1 or newer.

## 2.56.1

- **Fixed:** Note to Self no longer fails with "That conversation isn't available" when loading or sending messages (`me_…` conversation IDs were rejected by the server's conversation ID validator).

## 2.56.0

- **Note to Self (encrypted self-messages).** Keep private, end-to-end encrypted notes, links, songs, albums, playlists and files just for yourself. Open **Note to Self** from the bookmark button in Messages, from **New message** (works even before you add friends), or from **Send to…** on any song, album or playlist. Keys are sealed solely to your own account so only your linked devices can read them, and disappearing messages and clearing work just like regular chats.
- **Fixed:** The Vibe Radio mood chips on Home now wrap neatly across lines instead of running off the right edge with no scrollbar.

## 2.55.1

- **Cleaner Music Notes bubbles.** Note bubbles in Messages and Friend Activity now float cleanly above each avatar with a subtle two-dot thought trail instead of overlapping the top of the avatar. Long notes and attached song titles no longer clip at the left edge or collide with neighbours, and the empty **+ Note** bubble sits neatly on the same baseline as active notes.

## Axdio for Windows 1.2.1

- **The window's buttons match your theme.** The minimise, maximise and close buttons in the top-right corner always sat on black, so they stood out with any theme that isn't pure black. They now take the colour the player shows behind them, whatever theme plugin or custom CSS is on. With a light theme, the buttons turn dark so they're still easy to see. They follow along when you switch themes or open the full-screen player, and go back to black on the app's own pages (connecting to a server, "Can't reach your server"). Works with any Axdio server version.

## 2.55.0

- **Sort a playlist's songs.** A playlist's page now has a sort button, like Liked Songs: keep the playlist's **Custom order**, or show it by **Title**, **Artist**, **Album** or **Highest rated**. Play and shuffle follow what you see, while the playlist itself keeps its order on your other devices and in other apps. The choice is remembered for each playlist on that device. On the computer the button sits next to the playlist's search box (dragging songs to move them works in Custom order); on the phone it's the arrows button under the cover, the page says how it's sorted, and **Edit** always shows the playlist's own order. Collaborative playlists have the same button; sorting only changes your own view, never the order your friends see.
- **Podcast episodes offline in the Android app.** Choose **Download** in an episode's menu to keep it on your phone and listen without a connection, like songs in **Downloads**. Downloaded episodes have a small download mark, show up under **Downloaded** on the **Podcasts** page and at the end of **Downloads**, and play from the phone even when you're online. In a podcast's menu, **Download new episodes** brings each new episode down by itself (the newest one straight away if you haven't played it): the app looks whenever it starts or comes back to the front, and removes the episodes it fetched on its own once you've played them. Downloads follow your **Download on Wi-Fi only** setting, and where you are in a downloaded episode is kept on the phone, so it picks up in the right place offline too. Where you stopped while offline is sent to your server as soon as the phone is back online, so the web player and your other devices carry on from there (unless you've listened further on another device since; the newer place is kept).
- **Your own playlist covers.** Give any of your playlists a picture of your own instead of the four album covers. On the computer, click the cover at the top of the playlist (or choose **Edit details** in its menu), pick a picture and press **Save**; on the phone, choose **Change cover** in the playlist's menu. Smart playlists have **Change cover** in their menu too. The picture is cut to a square and shows in Your Library, on the playlist's page (whose colour follows it) and on your other devices straight away, and Subsonic apps such as DSub or Symfonium show it as well. The Android app shows it in your library and on the playlist's page, keeps it when you rename the playlist there, and can choose one too: **Change cover** in the playlist's menu (the three dots next to Shuffle) opens your photos. **Use the album covers** in the same place takes it off again. Pictures are saved without their camera or location details.
- **Bring your listening history from Spotify, Last.fm or ListenBrainz.** At the bottom of **Your stats** (or on its empty page), **Bring your listening history** takes the history another service gives you: Spotify's download (ask for **Extended streaming history** on Spotify's Privacy page for every year, or **Account data** for the last year, and upload the zip as it is), a Last.fm CSV export or a ListenBrainz export. Axdio shows what it found first: how many plays of songs in your library it can add, from when to when, how many were skipped early and don't count, and the most played songs that aren't in your library. **Add** puts every play in with its day and time, so Your stats, Rewind, Time capsule, play counts and smart playlists go back years from the start. Plays that are already there (from an earlier upload, or plays on Axdio you also scrobbled to Last.fm or ListenBrainz) are left out, and **Already brought in** shows each service with a **Remove** button to take its plays out again. Imported plays are yours alone, and don't earn XP or badges. On the computer and the phone.
- **Rate songs in the Android app.** A song's menu in the app has a **Rating** row with five stars, and Now Playing shows the stars under the song's name. Tap a star to rate the song that many stars, or tap the star it's already on to take the rating off. They're the same ratings as in the web player and Subsonic apps: a song rated on your phone shows its stars on the computer straight away, and the other way round, and smart playlists that use ratings pick up the change.
- **Smarter shuffle in the Android app.** Shuffle in the app now works like the web player's: songs by the same artist and from the same album are spread out over the whole list, and songs you usually skip come later. The song you start on (or the one playing when you turn shuffle on) stays first, with the rest of the shuffled list after it in the queue. Skipping a song in its first seconds counts toward its skips in the app too, shared with the web player, and a song now counts as played after 30 seconds (or half of a shorter song), as in the web player, instead of as soon as it starts. Turn it off under **Settings → Playback → Smarter shuffle** for a plain random order.

## 2.54.0

- **Podcasts.** The web player has a new **Podcasts** page (in your library, on Home, in the account menu on the computer and under Search on the phone). Find a podcast by its name, or paste the address of its feed (RSS) from the podcast's website, open it to see its episodes, newest first, and press **Follow** to keep it. Episodes play like audiobooks: they pick up where you stopped (also on your other devices and in Subsonic apps), at your audiobook speed, with back 15 and forward 30 seconds and the sleep timer. Tick an episode to mark it played, or use the podcast's menu to mark them all; **Continue listening** shows the episodes you're partway through. Your server reads the feeds and passes the episodes and pictures through, so the podcast sites never see your listeners' addresses, and a podcast's episodes aren't added to your history, Liked Songs or playlists. Apps that use Axdio's Subsonic connection (DSub, Symfonium and others) show the podcasts you follow in their podcast section, can follow new ones and play episodes the same way. Admins can turn podcasts off under **Features → Podcasts**.
- **Podcasts in the Android app.** **Your Library → Podcasts** in the app shows the podcasts you follow and the episodes you're partway through (**Continue listening**), and finds new ones by name or feed address. A podcast's page lists its episodes newest first with how long each is or how much is left, a played tick, and its notes (tap them to read more); **Follow**, **Mark all as played**, **Check for new episodes** and **Unfollow** are there too. Episodes play through your server like on the web: they start where you stopped on any device, keep your place as you listen, and count as played when they finish. In Now Playing an episode gets its own controls: its speed (tap to change, from 0.75× to 3×; songs keep playing at normal speed), back 15 and ahead 30 seconds, and the episode's notes where lyrics would be. The episode's menu marks it played or not played and takes you to its podcast.
- **Bring your podcasts from another app.** On the **Podcasts** page (computer and phone), **Import** next to **Your podcasts** (or **Import them from an OPML file** when you don't follow any yet) takes the OPML file other podcast apps export, or a plain list of feed addresses, and follows every podcast in it at once; their episodes appear a moment later. **Export** saves the podcasts you follow as an OPML file to take to another app.
- **Fixed:** "suggested songs" when making a playlist or adding to a shared one could offer a radio station as a song.
- **Fixed:** a song cover that couldn't load in the player bar sometimes showed a broken-picture icon instead of the plain cover.

## 2.53.0

- **Encrypted file uploads in chats.** Private DMs, group chats, and secret chats now support attaching, dragging and dropping, or pasting any file type (PDFs, archives, documents, audio files, installers, etc.). Every file is encrypted client-side in 512 KiB chunks with a fresh AES-256-GCM key whose details travel only inside the end-to-end encrypted message — the server never sees keys, filenames, or contents. Recipients see an encrypted file card with extension badge, size, and one-tap in-memory decryption/download, and admins can toggle **Files in messages** (`chat_media_files`) alongside the existing attachment size and quota limits.

## 2.52.0

- **Save your queue as a playlist.** The Queue has a new **Save as playlist** button next to **Now playing**, on the computer and the phone. It takes the song that's playing and everything up next (your queue, then the rest of the album or playlist you're playing from) and saves it as a new playlist, named after today's date so you can find it, or adds it to one you already have. Radio stations and songs from music sources that aren't in your library are left out. The **Create** menu's **Playlist from queue** now saves the whole queue too (it used to stop after 100 songs).
- **Rate your songs.** Give a song 1 to 5 stars under **Rate** in its menu on the computer (pick several songs to rate them all at once), in the **Rating** row of its menu on the phone, or with the stars under the title in Now Playing. Tap the same star again to take the rating off. Your ratings follow you to your other devices straight away, and nobody else sees them. **Liked Songs** can be sorted by **Highest rated**, and smart playlists have a new **Rating** rule ("Rating more than 3 stars", "Rating is Not rated") and a **Highest rated** order, plus a ready-made **Top rated** playlist to start from. Apps that use Axdio's Subsonic connection (Symfonium, DSub, Feishin and others) now show the same ratings and can set them too, so a song rated in one of them shows its stars in Axdio. Moving or renaming song files keeps their ratings, and their hidden state too. The Android app doesn't show ratings yet.
- **Release Radar shows what's new to you.** Releases your library doesn't have yet now come first, under **Not in your library**, and the ones you already have sit below under **In your library**, with **Open** (or **Play** for a single) taking you straight to them. Axdio now recognises an album you have in another edition ("Deluxe Edition", "Remastered", " - EP") and a single that's already a song on one of your albums, so they no longer show up as missing. With a music source like the Downloader set up, **Listen** plays a release from the source and **Get it** brings it into your library in one tap; they only pick the release with the same name by the same artist (before, the first search result was opened, which could be something else). Dates read "3 days ago" or "Nov 28", and EPs and compilations are called that.
- **Admins can turn Release Radar off.** Release Radar looks up the artists it follows on Deezer. The new **Features → Release Radar** switch turns it off, which also hides it from Home and the phone's settings; it's listed under **Privacy: outside connections** in the README.

## 2.51.0

- **Mood & Vibe Tuner Radio.** Start an instant mood session right from Home (**Late Night**, **High Energy**, **Focus**, **Workout**, **Chill**, **Melancholy**, **Party**, **Feel-Good**) or open the **Vibe Tuner** to dial in custom energy and tempo sliders. Blends matching local tracks (using genre, loudness, duration, and your taste) with enabled external music sources.
- **Release Radar.** See recent albums, EPs, and singles from your followed, taste, and top-played artists on a dedicated Home card and in the **Release Radar** dialog, with one-tap **Find & Play** for releases not yet in your library.
- **Living-Room Jukebox (QR Guest Queue & Upvoting).** Start a Jukebox from the menu to display a scannable QR code and short link (`/jukebox/<code>`). Friends on the room Wi-Fi or link can search songs, add requests, and upvote the queue from their phone browser with zero sign-in, while the host player automatically pulls the top-voted track next.
- **Big-Screen TV / Couch Mode (`/tv`).** A dedicated 10-foot living-room view with blurred album art backdrop, live synced lyrics, quick-play library shelf, keyboard/D-pad remote controls, and a Jukebox QR button.
- **Car / Driving Mode.** High-contrast oversized playback controls, extra-large swipe/tap targets, and Screen Wake Lock to keep the screen awake while driving.
- **Profile PIN Lock & Clean / Kids Mode.** Listening profiles can now be protected with a 4–6 digit PIN (PBKDF2-hashed on the server) and set to **Clean / Kids Mode** to hide explicit tracks (parsed from file tags and title markers) across playback, Discover, Release Radar, and taste recommendations.
- **Playlist URL Import & Auto-Sync.** Import playlists directly from public playlist links (including Deezer, M3U/M3U8, XSPF, and CSV URLs) or save them as **Auto-Sync** playlists that re-sync on demand (with optional auto-download via enabled external sources).
- **Per-Output EQ Profiles.** Save separate equalizer presets and band curves for **Default**, **Headphones**, **Car**, **Speakers**, and **Studio** outputs on desktop and mobile.
- **Queue History & Undo.** Clearing the queue now offers an instant **Undo** toast and a **Restore previous** option in the Queue view on desktop and mobile.
- **Save Friend Blend as Playlist.** Save any shared Taste Blend with a friend directly into your playlists with one click.

## 2.50.0

- **Additional listening profiles.** Multiple people using the same device can now switch between separate listening profiles (desktop avatar menu, mobile Home header, Profile, and Settings — works both signed in and signed out). Each profile keeps its own liked songs, playlists, play history, skips, recents, searches, and music taste.
- **Beginning music taste questionnaire & personalized Home.** New profiles and fresh listeners are guided through a two-step questionnaire to pick favorite genres and artists — with search for any genre (including adding custom genres) and any artist across the local library, enabled external music sources, and online artist catalog. Axdio uses these picks, similar artists, and external music sources (including source radio) to auto-populate Quick Picks, Your Taste Mix, Songs Picked for You, Artists for You, genre shelves, and Discover instead of showing random library items.

## 2.49.1

- **Fixed:** In the iOS Home Screen web app (such as iPhone 14 Pro Max), the bottom navigation bar is no longer clipped and the empty gap below it is gone — the app now fills the full screen edge to edge with all navigation icons and labels fully visible, including Now Playing and bottom sheets.

## 2.49.0

- **Custom cookie server refresh interval.** Under **Cookie server settings** on the Downloader page, admins can now enter any custom automatic refresh interval in **minutes**, **hours**, or **days** (from 1 minute up to 365 days) instead of choosing only 1, 3, or 7 days. The status card updates its next-refresh countdown (including minutes) as soon as you save, and existing day-based settings carry over automatically.

## 2.48.2

- **Fixed:** **Liked Songs** didn't open (clicking or tapping it did nothing) since 2.47.0, in the web player on computers and phones. It opens again, newest likes first.

## 2.48.1

- **Fixed:** the **Updates** page stopped seeing new versions after 2.46.0 and said "Up to date". The image registry lists versions 100 at a time, and Axdio only read the first 100; it now reads them all. Servers on 2.46.0 to 2.48.0 need one update by hand (`docker compose pull && docker compose up -d`); after that the Updates page finds new versions again.

## 2.48.0

- **Smarter shuffle.** Shuffle no longer plays three songs by the same artist in a row or bunches up an album: each artist's songs, and each album's, are spread out over the whole list. Songs you usually skip in their first 30 seconds come up later than the rest (a full play of a song counts against its skips, so a song you've come back to isn't held back). It's on by default in the web player on the computer and the phone; turn it off under **Settings → Playback → Smarter shuffle** for a plain random order. Your skips stay with your account and nobody else sees them.

- **Hide songs.** Choose **Hide song** in a song's menu (on the computer you can select several) and Axdio stops playing it: albums, playlists, shuffle, radio, mixes, autoplay and Discover skip it, and Subsonic apps leave it out of random and similar songs. It stays where it was, dimmed and marked **Hidden**, and picking it by hand still plays it. The Android app leaves your hidden songs out too when it plays an album, a playlist or a shuffle, and its song menu has **Hide song** as well. **Unhide song** in the same menu brings it back. Your hidden songs follow you to your other devices, and nobody else sees them.
- **Undo puts a removed song back where it was.** Removing songs from a playlist and pressing **Undo** used to add them at the end; now they go back in their old places, on the computer and the phone, in your own playlists and collaborative ones (where they also keep the name of whoever added them). Removing a song from its menu on the phone now offers **Undo** too.
- **Artists have their own picture.** Artist pages, the artist circles in Your Library, search and Now Playing's About the artist used to show one of the artist's album covers. Now they show a picture of the artist: a picture in the artist's folder (artist.jpg, or folder.jpg or one named after the artist in the folder that holds their albums), else the artist's picture on Deezer. Subsonic apps get it too. New artists are looked up after each scan, and **Find missing covers** on the admin panel's Cover art card, which now counts artist pictures as well, asks again for the ones not found. Only the artist's name is sent, and **Find missing covers online** under Library turns it off. Artists without a picture keep showing an album cover.
- **Artist pictures in the Android app.** The app now shows the same artist pictures as the web player on artist pages, the artist circles in Your Library and Home, search, artists shared in chats and the Artists list in Android Auto. Artists without a picture keep showing an album cover.

## 2.47.0

- **Covers for songs that had none.** Songs without a picture inside the file now use the cover picture in their album's folder (cover.jpg, folder.png, front.webp, Windows Media Player's AlbumArt files, a picture named after the album, or the only picture in a folder of one album). When there's none, Axdio looks the album up online, on MusicBrainz's Cover Art Archive first, then iTunes and Deezer (songs without an album are looked up by title), and shows the cover it finds everywhere: in the player, on the phone, in the Android app and in Subsonic apps. New albums are looked up after each scan; albums nothing was found for are tried again after a month. Your music files are never changed. Only artist, album and song names are sent; turn it off under **Library → Find missing covers online**.
- **See where covers came from.** The new **Cover art** card under **Metadata & lyrics** in the admin panel counts the songs with a picture in the file, in the folder and found online (and where), lists the covers found online and the albums still without one, and **Find missing covers** looks again straight away.
- **The right picture from inside the file.** When a song file holds several pictures (front, back, booklet), Axdio now shows the front cover instead of whichever came first, reads covers in WAV files with ID3 tags and older Ogg files too, and notices when a file's cover was replaced.

## 2.46.1

- **Liked Songs is newest first again, everywhere.** Songs you like now always go to the top of Liked Songs, in the order you liked them, on the computer, on the phone, in the Android app and in Subsonic apps. Before, a like made on one device could land somewhere in the middle on another, External songs liked before they were in your library always sat on top, and Subsonic apps got Liked Songs in a random order. Axdio now remembers when each song was liked (an External song keeps the time you liked it once it arrives in your library), and Subsonic apps get that date as the song's "starred" date. The sort that does this is now called **Recently liked**. Songs liked before this update keep their old order, below the new ones.

## 2.46.0

- **Playlist folders.** Group your playlists into folders in Your Library. Make one with **Playlist folder** under the + next to Your Library, then put playlists in it with **Move to folder** in a playlist's menu, or by dragging a playlist onto the folder on the computer (drag it onto an empty part of Your Library to take it out again). On the computer a folder opens and closes right in the sidebar; on the phone tapping it shows its playlists. Play, shuffle, queue or download a whole folder at once, and rename or delete it from its menu (deleting a folder keeps its playlists). Folders are the same on all your devices; apps that use Axdio's Subsonic connection keep seeing all playlists in one list.
- **Find a song by its lyrics.** Type a line you remember into search and a **Lyrics** section shows the songs it's from, with the line and your words in bold; click or tap one to play it. The new **Lyrics** filter shows them all. It searches the lyrics Axdio already has: lyrics files next to your songs, lyrics synced in the player, lyrics stored inside the song files and lyrics shown in the player before, so nothing is looked up online. On a big library Axdio needs a little while after updating to read them all, and new songs are added by themselves. Works on the computer and the phone; turning **Lyrics** off under **Features** turns it off too.
- **Lyrics stored inside song files now show up in the player.** Many songs carry their lyrics in their tags. Axdio now shows those when a song has no lyrics file of its own: synced ones straight away, plain ones when LRCLIB has nothing better.
- **Bring your playlists from other apps.** Choose **Import playlist** under the + next to Your Library (on the phone: the + on Your Library) and pick a playlist file: an M3U or M3U8 from another music player, a CSV such as a Spotify playlist saved with Exportify, an XSPF, or a plain text file with one "Artist - Title" per line. Axdio finds each song in your library (by its file when the list has one, otherwise by title and artist, so "Remastered 2011" and "feat." don't get in the way while a remix stays a remix), says how many it found, lists the ones that aren't in your library (with **Copy list**, handy for finding them later), and saves the rest as a playlist you can name.
- **Export a playlist.** The menu of a playlist, a smart or collaborative playlist and Liked Songs now has **Export playlist**, which saves it as an M3U8 file (for other music players on the same music files) or a CSV file (for a spreadsheet). Axdio's own import reads both back.
- **YouTube cookies that keep themselves fresh.** YouTube keeps asking servers to "confirm you're not a bot", and a cookies.txt exported by hand stops working after a while. Now a small cookie server can run next to a browser that stays signed in to YouTube (a separate computer or container, set up once: see tools/youtube-cookies), and Axdio gets fresh cookies from it by itself: when YouTube turns the old ones down (the Downloader then tries again straight away) and every few days. Set it up on the Downloader page under **Cookie server**.
- **See whether the cookies are working.** A Cookie server card on the Downloader page says how things stand: Cookies working, Can't reach the cookie server, Signed out of YouTube on it, or YouTube doesn't accept the cookies, each with what to do about it, plus when it was last checked, when fresh cookies last came and when the next ones are due. **Check now** looks again, **Refresh now** gets fresh cookies at once. Axdio checks by itself every 15 minutes and notes problems on the Activity page. Cookie values are never shown or logged.

## 2.45.0

- **Axdio in the car with Android Auto (Android app).** The Android app now shows up as a music app in Android Auto and on other car screens, and you can look through your music from the car's screen: Recently played, Liked songs, your playlists, albums (as a grid of covers) and artists. Pick a song and the rest of its album or playlist plays after it; search works from the car too, by typing or by voice. Headphones, smartwatches and other apps that browse media see the same lists.
- **Like a song from the notification and lock screen (Android app).** The music notification, the lock screen and the car now have a heart button next to the controls: tap it to add the song playing to Liked Songs, tap again to take it out. It fills and empties straight away when you like the song in the app, on the widget or on another device too.
- **The Downloads screen shows what's still on its way (Android app).** Under the song count it now says how much space your downloads take, and while songs are downloading it says how many are left, or that they're waiting for Wi-Fi or a connection. Songs that failed to download can be tried again with **Retry**, and **Cancel** stops the ones still waiting.
- **Dialogs, menus and Now Playing work properly from the keyboard and with a screen reader.** When a dialog, a menu or a sheet opens, the keyboard goes into it, Tab moves round its buttons without wandering off to the page behind, and closing it (Escape, Cancel or picking something) puts you back on the button you started from. Menus opened from the keyboard start on their first item, and the arrow keys move through them. The full-screen player on the computer and Now Playing, lyrics and the queue on the phone are announced as their own screens, and the page behind them stays out of the way. The same goes for Rewind, Your stats, Discover, Daily and the other full-screen pages.
- **Screen readers hear more of Now Playing.** The seek bar says "1:23 of 3:45" instead of a number out of a thousand, volume is read as a percentage, shuffle says whether it's on, repeat says whether it repeats everything or this one song, and with Now Playing open the next song is announced when it starts. Icon buttons on the computer that only had a tooltip (More options and others) now have a name screen readers can read.
- **Reduce motion is respected everywhere.** When your phone or computer is set to reduce motion, Now Playing's visuals show a still picture in the album's colours instead of moving with the music, the cover doesn't pulse, long song titles end in "…" instead of scrolling, lyrics and pages jump instead of gliding, and Rewind's numbers appear at once instead of counting up.
- On the phone, the row of cards on Home can be scrolled from the keyboard, and Now Playing no longer slides sideways when a long device name ("Playing on …") makes the bottom row too wide; the name now shortens with "…".

## 2.44.0

- **What you change on one device shows up on the others right away.** Like a song in the browser and the heart fills on your phone within about a second, and the other way round. The same goes for playlists (new, renamed, deleted, songs added, removed or moved), smart playlists, artists you follow and albums you save, recently played, audiobook progress, your name and photo, collaborative playlists and friend requests. Pages that show them update in place, without reloading and without losing your place. Changes made in Subsonic apps (starring a song, editing a playlist) show up too. Works in the computer and phone players and the Windows app; the Android app (from version 1.13.0) picks up likes, playlists and recently played the same way while it's open, and catches up when you come back to it. No setting to turn on, and nothing extra to set up behind a proxy.

## 2.43.2

- **On an iPhone, Axdio from the Home Screen now fills the whole screen.** iOS could lay the app out one status bar's height shorter than the screen, leaving the bottom bar floating above an empty strip. Axdio now notices this and stretches the app to the bottom edge, with the bar's icons just above the home indicator (the extra space 2.43.1 took out from under the icons is back). In Safari, on Android and on computers nothing changes.
- **On an iPad, the player reaches the bottom of the screen too**, with the player bar just above the home indicator instead of above a black band.
- Tap **Version** in Settings on the phone to see the screen's measurements (handy if the bar still looks off on your phone: send a screenshot of it).

## 2.43.1

- **iPhone and iPad: the tab bar sits at the bottom.** In the phone player, the empty strip under the bottom navigation (left for the home indicator) is mostly gone, so the tab bar sits low like an iPhone app's own, with the mini player and messages following it down. Phones without a home indicator are unchanged.

## 2.43.0

- **The phone player works better with a screen reader and keyboard.** The bottom bar is announced as the main navigation and says which page you're on; the mini player's buttons (like, play, devices) are no longer hidden inside one big "Open Now Playing" button; rows of albums and artists on Home can be scrolled from the keyboard; and Space or Enter on a focused button presses that button instead of pausing the music.
- **The computer player works from the keyboard.** Album and playlist cards, the sidebar, home cards and settings can now be reached with Tab and opened with Enter; switches in Settings flip with Space and keep their place. Screen readers hear every setting's switch by name and whether it's on. Faint grey text (hints, subtitles, the Ctrl K label) is a little lighter so it's easier to read, on the computer and on the phone. Press ? for the list of shortcuts.
- **The player opens about twice as fast on big libraries.** Measured on a 20,000-song library on a Raspberry Pi, signed in, with the library already saved on the device: the computer player is ready in about 2 seconds instead of 4.5, the phone player in 2 to 3 seconds instead of 4. Covers of songs without artwork used to make the server look through the whole library for each one (up to almost a second each, holding up everything else, the library check included); they now take a few milliseconds. The player also indexes the library faster (0.4 s down to 0.3), uses a little less memory (12 MB down to 11), starts its first steps side by side instead of one after another, and no longer draws the home page twice behind the loading screen. Songs with no artwork on their album or artist share one placeholder image instead of asking the server for one each.

## 2.42.1

- **Checked in Safari's own engine on iPhone SE, iPhone 15, iPhone 15 Pro Max and iPad sizes**, in the browser and as a Home Screen app: the bottom bar, mini player, Now Playing, the Add to Home Screen guide, the launch screen and every main page fit and work there.
- The **Friends** button on your profile no longer shows a green dot when nobody has sent you a friend request.
- On an iPad held upright (or a narrow computer window), the search box at the top says **Search** instead of a hint cut off mid-sentence.

## 2.42.0

- **Axdio on an iPhone or iPad, day to day.** The lock screen and Control Center now show **previous** and **next song** while music plays, instead of skip-10-seconds buttons (iPhones show one pair or the other). Audiobooks get **15 seconds back** and **30 seconds ahead** there, like in the book player. On a radio station, the lock screen no longer offers to seek in a live stream.
- On an iPhone or iPad, the equalizer, volume boost and normalization start again by themselves after a phone call, Siri or another app's sound, when you come back to Axdio, and at your next tap, instead of the song playing on in silence. Settings says plainly that Safari can quiet these effects while the screen is locked, so you can leave them off for lock-screen listening.
- **Mute works on an iPhone and iPad.** Safari doesn't let a page set the volume (the side buttons do), so mute used to do nothing; it now silences the song. On an iPad, the volume slider (which couldn't move the sound) is gone; mute stays, and the slider is still there when you set the volume of another device with Connect.
- Tapping a text field on an iPhone no longer zooms the page in. Swiping a song to the right to queue it no longer catches Safari's swipe from the edge to go back.
- On an iPad, Settings says why crossfade and gapless playback aren't there (Safari plays one song at a time) instead of offering switches that did nothing, and **Match volume between songs** is left out there, as on iPhones.
- In Safari on an iPhone or iPad, Downloads says that Safari can clear downloads when Axdio hasn't been opened for a week, and that Axdio on the Home Screen keeps them.
- The computer player in a narrow window (or on an iPad held upright): the sidebar now shrinks to icons even after you've dragged it wider, page headers that stack (Downloads, albums, playlists) show their title again, and the search box's Ctrl K hint no longer runs into its placeholder.

## 2.41.0

- **Add Axdio to your iPhone's or iPad's Home Screen, step by step.** The first time you open the player in Safari on an iPhone or iPad, a short guide shows how: tap Share (with a picture of the button, and where to find it on an iPhone, an iPad, or in Chrome and other browsers), choose **Add to Home Screen**, tap **Add**. It comes up by itself once; after that it's under **How** on the Home banner, in Settings, and behind **Install app** on an iPad. In a browser inside another app (Instagram and the like), it says to open the page in Safari first.
- The Home Screen icon is now a proper square Axdio icon on iPhones and iPads (before, without an uploaded app icon, iOS used a screenshot of the page). An uploaded app icon still replaces it, and so does an uploaded favicon if it's a PNG big enough for a Home Screen.
- Opening Axdio from the Home Screen shows a dark launch screen with the app's icon instead of a white flash. The Home Screen name follows the server's name.

## 2.40.0

- **The phone player feels at home on an iPhone.** The bottom bar (Home, Search, Your Library) is now a bar of its own, flush with the bottom of the screen and the home indicator, with a thin edge and the page scrolling under it softly blurred, instead of a dark fade laid over the page with song titles showing through the labels. The mini player sits just above it. While you type (search, a form, a message), the bar and mini player step out of the way instead of floating up on top of the keyboard, and when the keyboard closes the page is put back where it was, without the gap iPhones sometimes leave. The buttons on the bar and the mini player are a full fingertip in size, and taps react at once. Works in Safari and in Axdio added to the Home Screen, and on Android phones' browsers too.
- **Faster on big libraries.** Measured on a 20,000-song library on a Raspberry Pi: smart playlists open and preview about 6 times faster (4 seconds down to 0.7), checking the music folder for new and changed songs when nothing changed takes half a second instead of 2.7, and rebuilding the library after a change takes half the time (1.9 seconds down to 0.9). The player's library download is ready-made between changes, so opening the player answers in about 0.01 seconds instead of 0.24 (on every device and every reload). In Subsonic apps, the genre list and songs by genre open in a few milliseconds instead of an eighth of a second, and starred songs load in a third of the time. The Discover feed gets its next songs three times faster (0.33 seconds down to 0.1). The server starts faster too: it now sorts the library once when it starts instead of twice (on 20,000 songs, ready in 1.8 seconds instead of 2.5).
- **Smart playlists: rule groups.** A smart playlist can now say "this or that, and the rest": **Add group** puts in a box of rules of which **any** one is enough (or **all** must match), next to the other rules. "Never played, and genre is Synthwave or artist is Kavinsky" or "liked, and any of: Shoegaze, Dream Pop, Slowcore" are one playlist now instead of several. Each group says how many songs it lets through, and each of its rules how many it does on its own. With External music on, every artist in an "any of" group is looked up.
- **See the songs while you edit.** The smart playlist editor shows the first songs of the playlist as you change the rules, not only how many there are.
- **Why is this song here, or why isn't it?** Tap a song in the editor's preview to see each rule, whether the song matches it and what the song has for it ("Genre: Alternative Metal", "Last played 12 days ago", "Year: 1968"). To find out why a song is missing, type its name under **Why isn't a song here?** and tap it: it says which rule leaves it out, or that the playlist's **Most songs** limit stops before it. Works on a computer and on a phone.

## 2.39.0

- **Smart playlists: side projects.** The **Similar artists like** rule has a new option, **Side projects too**: it also takes in the other bands of the named band's members and their solo work, or the bands a named person plays in. "Like Deftones, side projects too" brings Crosses, Team Sleep and Palms through Chino Moreno. While you edit, the rule says which side projects have songs in your library. The band members come from MusicBrainz (only the artist names in the rule are sent) and are kept for a month.
- Smart playlists, tried out on a few dozen everyday playlists and fixed where they went wrong: featured artists written in a song's title now count as its artists: "Forgot About Dre (feat. Eminem)" is left out of "artist is not Eminem", and "Vivien [with Chino Moreno]" is in "artist is Chino Moreno".
- Smart playlists: with **Include subgenres and related genres** on, songs whose title or album says Christmas, and the well-known carols, count as Christmas music even when they're tagged Pop or Synthwave: "synthwave, genre is not Christmas" now leaves out "Silent Night 1985" from a synthwave Christmas album, and "genre is Christmas" finds Wham!'s Last Christmas. (Madonna's Holiday stays out.)
- Smart playlists: **Chill** (or Chillout) is now a genre family: Lo-Fi, Chillhop, Jazz Hop, Chillwave, Downtempo, Ambient, Trip Hop and Lounge. "Chill, shorter than 4 minutes, not played in the last 30 days" used to find nothing.
- Smart playlists: **Post-Punk** takes in Gothic Rock, Cold Wave and Darkwave; **Rock** takes in Post-Punk and songs tagged just "Alternative"; Cold Wave and Coldwave, Jazz Hop and Jazzhop, and Chill Out and Chillout are now the same genre, so "goth" finds cold wave and "lo-fi" finds jazz hop.
- The line under a similar artists rule no longer lists the artists you named among the similar ones it found.

- **Smart playlists: subgenres and related genres.** A genre rule (**is** or **is not**) now has **Include subgenres and related genres**. With it on, "genre is Rock" also takes Alternative Rock, Hard Rock, Grunge, Shoegaze and Post-Rock; "Hip Hop" takes Rap, Boom Bap, Trap, Drill and Phonk; "Electronic" takes House, Techno, Drum & Bass and Synthwave; "Synthwave" takes Outrun and Retrowave; and "genre is not Christmas" leaves out Holiday too. Axdio knows the families of a few hundred genres, and reads the rest from their names ("Melodic Death Metal" is Metal, "Indie Folk" is Indie and Folk). It's on for new rules; rules you made before stay exactly as they were until you tick it. Off, a rule matches only the genre it names, as before.
- **Songs without a genre tag now count in genre rules.** A song with no genre takes its artist's: first the genres of the artist's other songs in your library, otherwise the genres MusicBrainz lists for the artist, looked up in the background and kept for a month (the playlist picks them up the next time it's opened). Only the names of those artists are sent, nothing about who asked. Admins can turn the MusicBrainz part off under **Features → Genres from MusicBrainz for songs without one**.
- **External music by genre.** With External music on, a smart playlist whose rules name a genre but no artist, album or song ("genre is Shoegaze, shorter than 5 minutes") now also searches the source for that genre and takes in what it finds, also songs that aren't in the library yet.

- **Smart playlists: similar artists.** A new rule, **Similar artists like**, takes one or more artists ("Deftones, Burial") and finds the artists that people who listen to them also play, then puts their songs in the playlist. Choose how far it goes (**Closest matches**, **Close matches** or **Wider**) and whether the artists you named are in it too. It works with every other rule: "artists like Deftones, artist is not Deftones, year after 2010", or **not like** to leave a sound out. While you edit, the rule says how many similar artists it found and which of them have songs in your library. With External music on, it also brings in the top songs of those artists from the source, also ones that aren't in the library yet. You make it in the web player, on a computer or a phone, and the playlist plays wherever your smart playlists do, Subsonic apps included. The similar artists come from ListenBrainz (and Last.fm too when the admin has set a Last.fm API key), with MusicBrainz to find the right artist when several share a name. Only the artist names in the rule are sent, nothing about who asked, and answers are kept for a week. Admins can turn the lookup off under **Features → Similar artists from ListenBrainz in smart playlists**; the rule then uses what the server knows itself (featured artists, compilations and what its listeners play together).

## 2.38.0

- **Many more genres in smart playlists.** A genre rule now suggests over 500 genres and styles as you type, not only the ones your songs are tagged with: shoegaze, phonk, UK drill, hyperpop, midwest emo, lo-fi, synthwave, darkwave, amapiano and hundreds more, after your library's own genres. Useful for External music and for music you haven't added yet. You can still type any genre you like.
- Smart playlist genre rules now know that different spellings and short names mean the same genre: **DnB** is Drum & Bass, **RnB** is R&B, **lofi** is Lo-Fi, **alt rock** is Alternative Rock, **prog** is progressive, **K-Pop**, **OST** and soundtrack, **Rock 'n' Roll** and many more, also inside longer genres ("genre contains drum and bass" finds Liquid DnB). Genres that are only related stay apart: a rule for hip hop doesn't pull in songs tagged rap. Works in the web player, the Android app and Subsonic apps.

- **Your stats.** A page with your own listening numbers, for the last 30 days, this year, any earlier year or all time: **Your stats** in the menu under your picture on a computer, and on your profile on a computer and a phone. It shows the minutes you listened (and how that compares with the 30 days or the year before), plays, songs, artists, albums, the days you listened and your current streak; a chart of your minutes day by day, month by month or year by year; **When you listen**, a grid of the weekdays and hours you play most; your top artists, albums and songs (tap one to open it, or play your top 10); your top genres and decades by share of your listening time (spellings like Hip-Hop and hip hop count as one, and songs without a year of their own use their album's); and how much was new to you: the share of the songs you played that you'd never played before, new artists, and over all time how much of the library you've played. Only you can see your stats: there's no friends' or admin view of them. Admins can turn the page off under **Features → Listening stats**.

- **Sync lyrics yourself (admins).** When a song has no lyrics, or they're out of time, admins can fix it in the player: **Sync lyrics** in a song's menu, or **Add lyrics** / **Sync lyrics** in the lyrics view, on a computer and on a phone. Type or paste the words, one line per sung line (a line with just ♪ marks a break), then tap **Time this line** (or press Space on a computer) as each line starts while the song plays. Made a mistake? **Undo time** takes the last one back and rewinds a little, choosing a line lets you time it again from there, and **0.1 s earlier** / **later** fine-tunes it. Lyrics you already have come up with their times, so fixing one line takes seconds. Lyrics without timing can be saved too. They're saved as a .lrc file next to the song, the way other music apps keep them (or in Axdio's settings folder when the music folder is read-only), and show at once in the web player, the Android app and Subsonic apps. Right after saving, **Undo** puts the old lyrics back. Admins can turn it off under **Features → Sync lyrics in the player**.
- Lyrics files next to your songs (song.lrc, from the lyrics scanner or another app) are now shown in the player and in Subsonic apps. Before, the player only looked lyrics up on LRCLIB. The Android app does this from version 1.12.0.

- **Edit tags and covers in the player (admins).** Admins now have **Edit details** in a song's menu (also for several selected songs) and **Edit album details** in an album's menu, in the web player on a computer and on a phone. Change the title, artists, album, album artist, year, genre, track and disc numbers, and choose a new cover or take it off. For an album, the changes go to every song in it; fields where the songs differ say "Several values" and are left as they are unless you fill them in. Before anything is written, **Review changes** lists exactly what will change and in how many files, and only **Save to files** writes it. Right after saving, **Undo** puts everything back, the old cover too (Axdio keeps a replaced cover for a day for this, then deletes it). The new cover shows straight away everywhere, without waiting for browsers to forget the old one. Files aren't renamed or moved. Works with FLAC, MP3, M4A/M4B, Ogg Vorbis, Opus and WAV. Admins can turn it off under **Features → Edit tags in the player**.
- The library's other tag tools (the title fixer, the library audit and plugins) can now write tags into Ogg Vorbis, Opus and WAV files too; before, those files were silently left as they were.
- Fixed: one song whose track number was written as "4/12" (track 4 of 12, as many taggers do) stopped the library from picking up new and changed songs. Such numbers are now read as the track number they start with.

- **Wake up to your music (Android).** The Android app has an alarm: **Settings → Wake up to music**. Pick the time, the days it repeats (or none for just once), and what it plays: **Liked Songs**, one of your playlists, your whole library, or what you were listening to, shuffled or in order. **Gentle start** begins almost silently and brings the music up to full volume over the time you choose (30 seconds to 10 minutes, or off), and the media volume is turned up to a third if it was lower, so a quiet phone still wakes you. When it goes off, the notification has **Snooze** (5 to 30 minutes, you choose the length; the music picks up where it paused), **Stop** and **Keep playing**; pausing the music stops the alarm too. It uses Android's alarm clock, so it rings on time even when the phone is idle, shows in the status bar and on the lock screen, and is set again after the phone restarts. Without a connection only downloaded songs play, and if no music can play at all (signed out, no connection and nothing downloaded), the phone's own alarm sound rings instead, so the alarm is never silent. The alarm lives on the phone only; nothing about it is sent to the server. Comes with Axdio for Android 1.12.0.

## 2.37.1

- Fixed: a smart playlist rule like "added in the last 1e999 days", an absurdly large number in an admin setting, or a Subsonic app saving a bookmark at an impossible position made the server fail with an error. Now you get the same plain "use a number" message as for any other wrong value.
- Fixed: seeking or resuming near the end of a song could leave some players waiting forever. When a player asked for more of a song than the file holds, Axdio promised bytes it never sent; it now answers with what is there, understands requests for "the last part of the file", and says plainly when a request starts past the end.

## 2.37.0

- **Fixed: smart playlist rules now find (and leave out) what you tell them.** Rules compare words the way people type them: capitals, accents, punctuation and spacing no longer matter, so "beyonce" finds Beyoncé, "acdc" finds AC/DC, "dont stop" finds "Don’t Stop Me Now", and "hip hop" finds songs tagged Hip-Hop, HipHop or "hip  hop". **Artist** rules now count everyone a song credits, so "artist is Pharrell Williams" finds "Daft Punk feat. Pharrell Williams", and "artist is not" leaves those songs out too. **Year** and **Decade** use the album's year for songs that have none of their own, and a year written inside a longer date is read too. **Length is 4** now means anything from 4:00 to 4:59 (before, only songs exactly 4 minutes long). There's a new **starts with** for text rules. With more than one rule, the editor shows under each rule how many songs it lets through on its own, so the rule that leaves songs out is easy to spot. The editor's count and the playlist always come from the same rules on the server, in the web player, the Windows app and Subsonic apps.
- **Browse by genre, decade and folder.** **Search** now starts with **Your genres**: the biggest genres in your library as tiles, each with the cover of one of its albums. A genre's page has its albums (the ones with most of its songs first), its artists and every song in it, with **Play**, **Shuffle** (and a search box on a computer), and the decades its songs come from one tap away. Spellings are merged, so "Hip-Hop", "hip hop" and "HipHop" are one genre, a song tagged "Jazz; Soul" is in both, and tags like "Unknown" are left out. **Decades** works the same way for every decade in your library, with the albums in order of release and the genres of that decade. Album pages link to their genres and their decade under the song list.
- **Browse your music folder.** For libraries organised by folder, **Search → Folders** shows the music folder the way it is on disk: folders with covers from the albums inside them, then the songs right in each folder, and the path back up at the top. **Play** plays everything in a folder and the folders inside it, in order. Admins can turn this off under **Features → Browse by folder** when the folder names are untidy or say more than the tags do. Audiobooks keep their own place and aren't in genres or decades; music shared by other servers has no folders here.

## Android 1.11.0

- **Sound effects in the Android app.** The equalizer, volume boost and normalization from the web player are now in the Android app: **Settings → Equalizer and volume**. Pick one of the same 12 presets (Bass Booster, Vocal Booster, Late Night and the rest) or drag the six points on the curve to shape your own; changes play right away. **Volume boost** goes up to 600% for quiet recordings or weak speakers, and a limiter keeps boosted sound from clipping. **Volume normalization** evens out loud and quiet songs, and **Match volume between songs** brings loud recordings down to the level of the rest using your server's measurement of each song. The effects run inside the app's own player, so they sound the same on every phone, work with downloads and Data saver streams, and carry across gapless song changes. With everything off the sound is left untouched.

## Android 1.10.0

- **Share to your Axdio chats from other apps (Android).** Axdio is now in Android's share menu. Share a photo, a video, an audio file or a link from your gallery, browser or any other app, choose **Axdio**, and a **Send to…** screen opens: your recent chats and group chats first, then friends you haven't chatted with yet, with a search when there are many. Pick one or several, add a message if you like, check the preview, and tap **Send**. Everything is encrypted on your phone exactly like photos and messages sent inside a chat, and the server's limits for chats apply (what it says when something is too big, too long or can't be sent). Audio files go as voice messages, up to 5 minutes. Your latest chats also show up directly in the share menu with your friend's picture, so one tap picks the chat (turn this off under **Settings → Recent chats in the share menu**), and holding the app icon opens them. If you aren't signed in, or messages are locked on this phone, the screen asks you to sign in or unlock first and then carries on. A text sent while offline goes out when you're back online. Secret chats can be picked only on the phone they belong to. Comes with Axdio for Android 1.10.0.

## 2.36.0

- **The Android app updates itself.** In the app's **Settings**, **App version** shows the version you have and checks for a newer one when you tap it. When there is one, you see what's new in it, and **Update** downloads it (with its progress), checks that it is exactly the file that was published, and hands it to Android, which asks you to confirm. The first time, Android asks you to allow Axdio to install apps; the app explains this and opens that setting for you. The app also checks quietly once a day when it starts (turn off **Check for updates automatically** in Settings to stop that), and when an update is ready, a short note at the top of Home says so; close it with its × to hide it until the next version. Nothing is installed until you tap **Update**, and your sign-in and downloads stay. Comes with Axdio for Android 1.9.0 (install that one by hand once). The app asks your server which version is newest; with servers before 2.36.0 it asks GitHub directly.
- **For the apps:** `/api/apps` now also gives each app's file address, its SHA-256 checksum and its release notes.

## 2.35.0

- **Discover starts songs almost instantly.** Each card in **Discover** now plays a short clip cut ahead of time from the song's catchiest part, and the next few cards' clips are downloaded while you listen (just the next one on mobile data), so a swipe goes from the scroll to sound in about 0.3 seconds instead of loading the song and jumping into it. On a test server that was 0.7–0.9 seconds per swipe for lossless before and 1.8–2.5 seconds with data saver; both are now 0.3–0.37 seconds, including the scroll. **Play** still plays the whole song in your usual quality. Songs from a library source or another server play the way they did.

## 2.34.0

- **No more password to install a plugin.** Installing a plugin from the **Plugin Store**, a link, a file or a folder no longer asks for your admin password: the install screen still shows what the plugin is, where it comes from, what it will be able to do and whether its download matched its catalog's checksum, and nothing is installed until you press **Install**. If you'd rather type your password each time, turn on **Security → Ask for my password before installing plugins**. Updating and going back to an earlier version work as before.

## Android 1.8.1

- **Messages has its own tab.** **Messages** sits in the bottom bar next to Your Library, with the number of unread messages on it, so your chats are one tap away from anywhere. It shows when the server has private messages turned on.
- **Fixed:** starting a new chat (and adding people to a group) failed with "The coroutine scope left the composition": the request was cancelled when the friend picker closed. It now finishes and opens the chat.

## 2.33.1

- **Fixed:** a plugin you put back on an older version from the **Plugin Store** never heard of newer versions when its catalog gives each version its own download. The **Plugins** page and its **Updates** list now show the newer version, and **Update** (or automatic updates, when turned on) installs the newest version that works with your server, checked against its catalog's checksum. The Store also no longer says such a plugin "came from" somewhere other than its catalog.
- **Fixed:** version numbers are now compared the way people read them. `1.2` and `1.2.0` are the same version, so a plugin no longer shows an update to the version it already has, and a test version like `2.0.0-beta.1` or `2.0.0-rc.1` comes before `2.0.0`, so the release is offered as an update. When a catalog lists test versions without saying which version is current, the Store offers the newest release, not the test version. Test versions are marked **Test version** in a plugin's version list and can still be installed by hand.

## 2.33.0

- **Check a plugin before you publish it.** For people who make plugins, the **Plugin Store** has a new **Making plugins → Check a plugin** page: give it a link to your repository, the .zip you're about to publish, or a folder on the server, and it goes through the plugin the way installing it and the Store will. It lists what would stop it from installing (marked **Fix**: a missing version, a category the Store doesn't know, an icon that's an SVG or isn't there, Python code that doesn't compile, a key or password file that would be served to anyone, a release tag that doesn't match the version), what the Store would show badly (**Suggestion**: no icon, screenshots, license or README, an icon that isn't square, no `axdio-plugin` topic on GitHub) and what's fine. It also gives the plugin's catalog entry, ready to copy, with the download's size and checksum. Nothing is installed and none of the plugin's code is run. The same check runs from a terminal with `python3 catalog/check.py`, and PLUGINS.md has a new **Publishing to the Store** guide: what a plugin needs, how its folder and manifest look, and what to do for each new version.
- **Fixed:** uploading a logo or favicon under **Appearance** failed since the Plugin Store came in (2.28.0), and the favicon was sent with the wrong type.

## 2.32.0

- **All plugin updates in one place.** When plugins have new versions, the top of the **Plugins** page now lists them together under **Updates**: each with the version you have and the one that comes, **What's new** in every version in between (from the plugin's catalog or its releases), whether the download will be checked against its catalog's checksum, and whether it updates itself. **Update all** updates them one after another, each checked the same way as when you press **Update**; if one doesn't update, the others still do, it stays on the version it had and its line says why, with **Try again**. You can stop after the one being updated, and the activity log says how the round went. A version made for a newer Axdio is left out and says so. Plugins downloaded from a link now show the version number their catalog gives instead of a code.

## 2.31.0

- **Go back to a plugin's previous version.** When a plugin updates (by itself or because you pressed **Update**) and the new version doesn't work as well, its menu on the **Plugins** page now has **Go back to** the version it had before, with one click and nothing to download: Axdio keeps a copy of the version each update replaces. Going back turns automatic updates off for that plugin so it stays put, and the newer version is kept in turn, so you can change your mind the same way. What the plugin saved stays as it is. This works for every plugin, wherever it came from, starting with its next update. The buttons at the top of the Plugins page also fit on a phone now.

## 2.30.1

- **Plugin updates are checked too.** When a plugin you installed has a newer version and its catalog gives a checksum for that download, the update is now checked against it before anything is unpacked, whether you press **Update** or the plugin updates itself, and a download that doesn't match isn't installed. The activity log says when an update matched. An automatic update that fails is tried again once a day instead of every few minutes, so it doesn't fill the activity log.

## 2.30.0

- **Safer installs from the Plugin Store, and any version you like.** When a catalog gives a checksum for a plugin's download (Axdio's own catalog does), the Store now checks the download against it before anything is unpacked, and refuses one that doesn't match, so a plugin that was swapped or changed after the catalog was made can't slip in. The install screen says whether the download matched or wasn't checked, along with what the plugin is and what it will add. Each plugin's **Versions** list now has **Install this** (or **Switch to this**) on older versions, so you can go back to one that worked better; automatic updates start turned off then, so it stays where you put it. When a plugin's newest version needs a newer Axdio than yours, **Install** offers the newest one that works on your server. Updates started from the Store go through the same check and install screen.

## 2.29.0

- **The Plugin Store finds plugins on GitHub.** Plugin makers no longer need a catalog to be found: when they give their plugin's GitHub repository the topic `axdio-plugin`, it shows up in the Store, marked **Found on GitHub**, with what its repository says about it: its name and description, its icon and screenshots if it has them, its README, its releases as versions with their notes, and what it will add to your server. Its page says plainly that it isn't in any catalog and nobody has looked at it. Installing works as for any plugin (you see what it is and give your admin password first). The Store looks on GitHub at most twice a day (or when you press **Look again**), only reads again what changed, and waits when GitHub asks it to. You can turn it off under **Plugin Store → Catalogs**, and add a GitHub access token under **Plugins → Updates and the Store** if you'd like it to look more often. PLUGINS.md ("Found on GitHub") explains it for plugin makers.

## Android 1.8.0

- **Secret chats and linking new devices from the Android app.** In a chat with a friend, the three-dot menu now has **Start a secret chat**: a chat that only this phone and the one device your friend opens it on can read, not your other devices or theirs. When a friend starts a secret chat with you, open it and tap **Open here** to make the phone its home on your side; a line at the top of a secret chat says which two devices it lives on. Signing out of the app ends the phone's secret chats, as in the web player. And when you set up private messages on a new computer or browser, your phone can now let it in: a **Link a new device?** question pops up in the app with the device's name and a code; check the code matches the one on the new device and tap **Approve** (or **Decline**).

- **Photos, videos and voice messages in the Android app's chats.** Photos and videos friends send now show right in the conversation: tap one to see it full screen (pinch or double-tap to zoom a photo, play, pause and scrub a video) and **Save** it to your phone if you want to keep it. Voice messages play in the chat, with their waveform filling in as they play; tap the waveform to jump ahead. To send, tap the picture button beside the message box and choose up to 10 photos and videos (what you typed goes with the first one as its caption), or, with the box empty, tap the microphone to record a voice message of up to 5 minutes and send it or throw it away. While a photo or video uploads its bubble shows the progress and a **Cancel** button. Your music pauses while you record or play a voice message or video, and carries on after. Everything is end-to-end encrypted on the phone before it's uploaded, the same way as in the web player, photos are redrawn first so their location and camera details stay on your phone, and what you receive is decrypted in memory and never stored on the phone unless you save it. The server's settings for which kinds may be sent and how big they can be apply here too.

- **Start chats and groups from the Android app.** The pencil at the top of **Messages** (or **New message** when there are none yet) lists your friends: pick one to open your chat with them, or pick several to make a group, with a name if you like. The three-dot button at the top of a chat opens its menu: for a group, who's in it and who's the admin, **Add people**, **Rename group**, **Leave group**, and, for the admin, removing someone (tap their name; you can also check their security code there). **Clear chat** removes a chat's messages from your devices while everyone else keeps theirs. Group names and member lists stay end-to-end encrypted and signed, the same way as in the web player.

## Android 1.7.0

- **Private messages in the Android app.** A **Messages** button (with the number of unread messages) sits at the top of Home. Your conversations and group chats are there with what was said last, and opening one shows the whole chat: send messages, react to one by holding it (or take your reaction back), copy its text or unsend your own, see when the other person has read what you sent, and play songs friends share in a chat from the moment they picked, straight from the conversation. Messages stay end-to-end encrypted: the app encrypts and decrypts them on the phone, the same way the web player does, and its keys are kept by Android's secure key storage. To bring your keys to the phone, approve it from a device where your messages already work (check that both show the same code), or type your recovery key; you can also turn private messages on from the phone, which shows your new recovery key once. A message written without a connection waits and goes out when the phone is back online (tap it to try again). Signing out of the app removes the keys from the phone. The shield at the top of a chat shows your **security code** with that friend, to compare in person or on a call and mark as verified, and when a friend's code changes the chat says so, with a **Check** button, like the web player does. The timer at the top of a chat sets **disappearing messages** (off, 1 hour, 1 day, 1 week or 4 weeks, the same choices as the web player); the chat says when they're on and who set them, and messages leave the screen as their time runs out. Comes with the next Android app update; starting new chats and groups, secret chats on the phone, and photos, videos and voice messages follow in a later update (for now the chat says to open those in the web player).

## 2.28.0

- **A Plugin Store in the admin panel.** **Plugin Store** (under Plugins) lists plugins you can add to Axdio, with featured ones up front, categories (themes, player, library tools, listening together and more), search, and filters for the category, the catalog, whether a plugin runs code on the server, and whether it works with your Axdio version. Each plugin has a page of its own with its screenshots (tap one to see it large), its README, its versions and what changed in each, what it will be able to do on your server, its license, website and where it's downloaded from, and Install, Update, Turn off and Remove buttons right there. Installing still shows what the plugin is and asks for your admin password first. Plugins that need a newer Axdio say so and can't be installed until you update.
- **Axdio's own plugin catalog.** The Store starts with Axdio's catalog, kept in Axdio's repository on GitHub, with the Midnight theme and the Hello example to begin with. Catalogs you add show up next to it, and each one (Axdio's too) can be turned off under **Plugin Store → Catalogs**. Plugin makers can now give their catalog entries a category, tags, an icon, screenshots, a README, version notes and the Axdio versions they work with (PLUGINS.md, "Catalogs"); catalogs in the old format keep working.
- The Store's pictures and READMEs are fetched by your server, so your browser never contacts the catalogs' servers, and only real pictures get through.
- **Home takes you home in the Android app.** Tapping **Home** (or **Search** or **Your Library**) in the bottom bar while you're on an album, artist or playlist you opened from that tab now goes back to the tab's first page, and tapping it again there scrolls to the top. The tab you're in stays lit while you look around in it. Comes with the next Android app update. The phone web player already worked this way; it now also does after you've switched tabs and come back.

## 2.27.0

- **Sign in with another device.** Signing in on a TV, a shared computer or a new phone no longer means typing your password there. Choose **Sign in with another device** on the sign-in screen and it shows a short code and a QR code. Scan the QR code with your phone's camera (where you're signed in to the player), or open **Settings → Sign in a device** on any phone or computer where you're signed in and type the code. You see which device is asking, and whether it's on your network, before you tap **Approve**, and it signs in within a couple of seconds. Codes work once and only for 5 minutes, the device shows up under **Signed-in devices** where you can sign it out, and the activity log notes it. Works in the web player on computers and phones, on a private server's sign-in page and in the Windows app; the Android app gets it with its next update. It never opens the admin panel, which still asks for its own password (and two-factor code). Admins can turn it off: **Features → Sign in with another device**.

## 2.26.0

Axdio for Windows 1.2.0 comes with this release (switching servers, below).

- **External music in listening parties.** Songs from the Downloader (or another library source) that aren't in the library yet can now be played and queued in a party like any other song, and everyone in the party hears them in sync, with their artwork, also friends who can't use External music in the player themselves. Only people who may use External music can add it. Admins can keep parties to the library's music: **Features → External music in listening parties**.
- **No more External label on every song from a library source.** Songs from the Downloader (or another library source) that aren't in the library yet now look like any other song in lists, search and menus, on computers and phones; the **Get** button still shows which ones you can add. Admins who'd like the label back can turn on **Mark External songs** (Maintenance page, under Library scanning).
- **Switching servers in the Windows app is easy to find now.** It used to hide in the tray icon's right-click menu. Now there's **Switch server** in the player itself (**Settings → Axdio for Windows**, and the menu behind your profile picture), the shortcut **Ctrl+Shift+S**, and a **Switch server** button on the "Can't reach your server" page. The app remembers the servers you've connected to, with their names, so going back to one is one click on the Switch server page or in the tray menu, and × forgets one you don't use any more. Comes with the next Axdio for Windows update; the player's part needs this server version.
- **Smart playlists take in External music too.** When the server has a library source turned on (the Downloader's, say) and you're allowed to use it, a smart playlist also picks up matching songs that aren't in the library yet: your liked External songs, and what the source has for the artists, albums and titles your rules name. "Artist is Neon Coast" brings in that artist's songs and albums from the source, next to the ones you have. They play straight away, with their artwork and the usual **External** label and **Get** button, and songs the library already has show only once. While you edit, the count says how many of the matches are External. Each playlist has an **Include External music** switch (on by default) in its rules, for playlists that should stay with the library.
- **Subsonic apps get those songs too**, playing and showing artwork through the server, for listeners the source plays for. A source's "who can use it" setting now also applies in Subsonic apps.

## 2.25.0

- **Audiobooks.** Books and other long recordings get a player of their own. Put them in a folder called Audiobooks (or give them the genre Audiobook; .m4b files always count) and they play in order, start where you stopped, also on your other devices, and never crossfade or shuffle. While a book plays, the player has back 15 and forward 30 seconds instead of shuffle and repeat, a speed button (0.75× to 3×, kept for books only) and the book's chapters, read from the file itself or from a .cue sheet next to it: next and previous move between chapters, and the sleep timer can stop at the end of the chapter. **Audiobooks** in Your Library (and under Search on phones) shows the books you're in the middle of with how much is left, then the rest; Home has a **Continue listening** row. A book's menu can start it over or mark it finished. Admins choose which folders and genres are books, or turn them off: **Features → Audiobooks**.
- **Bookmarks in Subsonic apps.** Apps that keep your place in long tracks (Symfonium, DSub, Substreamer and others) now save it on the server, and it's the same place the web player picks up from. Books show as audiobooks there.
- Long one-word titles (an album called "Audiobooks", say) no longer break in the middle of the word on narrower windows: the heading gets smaller instead.

- **Internet radio.** Play radio stations from around the world in the player, next to your library: **Radio** in Your Library, on Home and under Search on phones, with the song that's on under the station's name when the station sends it (also on the lock screen and in Now Playing). Admins add stations for everyone with **Create → Radio station** (the + by Your Library); paste the station's stream address, or its .pls or .m3u link, and Axdio tries it and fills in the name, genre and website. Listeners can add stations of their own too, which only they see. Stations play through your server, so stations without HTTPS play on an HTTPS server and the stations never see listeners' addresses. Next and previous move between stations. Admins can turn radio off, or stop listeners adding their own: **Features → Internet radio**.
- **Radio in Subsonic apps.** Apps that have internet radio (Symfonium, DSub, Substreamer and others) list the server's stations and the listener's own, and can add, change and remove their own; the server's stations play through the server there too.

- **A waveform seek bar.** The seek bar in the player bar, full screen, the phone's Now Playing and the lyrics view shows the song's shape, its quiet intro, the build and the drop, with the part you've heard filled in, so you can see where to jump. Each song's outline is made once on the server the first time it plays (in a second or two, in the background) and kept, and the next song's is made while this one plays. Until it's ready, or for songs that aren't on the server, it's the plain bar as before. Turn it off in **Settings → Display** (**Appearance** on phones); admins can turn it off for everyone: **Features → Waveform seek bar**.
- **Smart playlists that fill themselves.** Choose rules (genre, artist, album, title, year or decade, when songs were added, how often and how lately you played them, liked or not, length, file format), whether songs must match all of them or any, an order and how many songs at most, and the playlist keeps up by itself as music is added and as you listen. Make one with **Create → Smart playlist** (the + by Your Library), from scratch or from a starting point: Recently added, On repeat, Forgotten favourites or Never played. While you edit, it says how many songs match. They sit with your other playlists on computers and phones, play, shuffle and download like them, and the tune button on one changes its rules. Each person's are their own. Admins can turn them off: **Features → Smart playlists**.
- **Subsonic apps get smart playlists too**, as ordinary playlists with their songs as they are right now (they're changed in Axdio, not in the app).
- **Genres and years for Subsonic apps.** Songs and albums now carry their genre and year, and browsing by genre or by year works in apps like Symfonium and Feishin. The first library scan after updating reads every song's tags once more to pick up genres; after that, scans are as quick as before.

## Android 1.5.1

- **The widget has a like button** (♥) to add the song to Liked Songs or take it out, and it fills in when the song is liked, in the app or on another device.
- **Shuffle and repeat on the 4×2 widget too**, with the song's times under its progress when it's a little taller. A square widget has them when it's wide enough, and the bar from 6 cells across; the heart shows in all but the smallest.

## Android 1.5.0

- **A home screen widget for Android.** It shows what's playing on the phone over its artwork, softly blurred, with colours taken from it, and has play/pause, previous and next; a bigger one also has the progress and times, shuffle and repeat. Resize it from a small bar to a large player and its layout follows. Its buttons work with the app closed too (the queue continues where it was), and tapping it opens the player.
- The Android app's source is in the repository now, under `android/`.

## 2.24.2

- **Shared pages show the song that's playing.** Playing one of the similar songs (or skipping to one) puts its artwork, title, artist and album on the left, with the page's colours from its artwork, and its title links to its own page. Back on the shared song, the page shows it again.
- **No more "Track 8 of 5".** The count was the album's songs in the library, not the album's: it now comes from the tags (like "8/12") when they have it, and otherwise a song past the songs here shows as just "Track 8".
- Install app no longer overlaps "Now playing" on shared pages in medium-width windows (it's an icon there).

## 2.24.1

- **Install app on shared pages too.** Opened on Windows or Android, a shared song, album or artist page has an **Install app** button next to Open, for the newest Windows or Android app.

## 2.24.0

- **Get the app from the player, like Spotify.** In a browser on Windows, an **Install app** button in the top bar downloads the newest Axdio for Windows installer. On an Android phone, a banner on Home (and Settings → Apps) gets the Android app. On an iPhone, it shows how to add the player to the Home Screen; elsewhere, where the browser can install the player as an app, it offers that. None of this shows inside the apps themselves. The server looks up the newest releases on GitHub (at most once an hour), and `/download/windows` and `/download/android` always lead to the newest file.

## 2.23.1

- **Discord status shows External songs' artwork** instead of the app's icon (the player keeps their artwork as a link through the server, which wasn't passed on).

## 2.23.0

Made for **Axdio for Windows 1.1.1** and **Axdio for Android 1.4** (both work with it as before without updating).

- **Control your other devices, like Spotify Connect.** While one of your devices plays, the others show it as their own player ("Playing on …"): the song, how far in, play or paused. Their controls act there: play and pause, skip, seek, volume, shuffle and repeat, and whatever you pick to play starts on that device. Changes show on every device at once (the players wait for news instead of asking every few seconds). Choose **This computer** / **This phone** in the device menu (or click the green "Playing on" strip) to bring the music over, or another device to send it there.
- **One device plays at a time.** Starting music on one of your devices pauses the one that was playing. (Signed out, devices on one network still see each other but don't pause each other.)
- **Discord status shows External songs**, with their artwork and a "Listen" link that works for whoever clicks it. Before, songs not in the library showed nothing.
- **Discord status no longer flickers off** when another player of yours is open: only the device that's playing says what you're playing.
- Each browser tab is a device of its own, so two tabs no longer contradict each other.

## 2.22.1

- **Liked External songs stay liked when they play.** Starting an External song you liked showed its heart (in its row and the player bar) as not liked, though it stayed in Liked Songs; liking it again then actually removed it. The hearts, the now-playing panel, the miniplayer and the rows on phones now count likes of songs that aren't in the library yet.

## 2.22.0

Made for **Axdio for Windows 1.1** (released alongside it), and fine without it.

- **The player knows when it runs in the Windows app.** Its miniplayer button opens the app's own mini player (a small window that stays on top), and Settings → Discord has a switch instead of a helper to download: the app talks to Discord on the computer itself.
- **Get the Windows app** from Settings when you use the player in a browser on Windows (a new Apps section, linking to the latest release).
- Turning on Discord status gives back the key it made (`POST /api/user/presence`), for apps that talk to Discord themselves. Making a new key still turns off the one before, so a helper set up earlier stops when the app takes over.
- The admin overview shows the start cache (how much it holds, and for how many songs) with the cover and lyrics caches.

## 2.21.0

- **Local songs start as fast as External ones, also from a network share.** The first 2 MB of songs (about 10 seconds of FLAC, a minute of MP3) are kept on the server's own disk: songs played lately, and songs the player expects next (the next in the queue, the first songs of the page or search you're looking at). A kept song starts from there at once while the music folder (a NAS, a drive that went to sleep) catches up with the rest, and asking for them ahead wakes the share's disks before you press play. **Library → Start cache** sets its size (1500 MB, about 750 songs; 0 turns it off).
- Smart transitions measure a song a few seconds after it starts playing, at the lowest disk priority, instead of reading the whole song from the music folder at the same moment it starts streaming.
- Songs stream from the music folder in larger reads (better over a network), and a FLAC's header is read for its length only once, not every play.

## 2.20.1

- **Shared libraries sync one at a time.** When the background sync of a library another server shares with this one ran at the same moment as one started by hand (or by connecting), one of them could fail writing the library's file, and the connection showed an error. Each library now syncs once at a time.

## 2.20.0

- **A queue on shared pages.** The queue button (beside the volume, or in the small player on phones, or Q) opens what's playing and everything after it, in the order it'll play: shuffled, the queue shows the shuffled order, not a surprise. Tap a song to jump to it. On a computer it opens over the right side; on a phone it's a sheet from the bottom.
- **Search looks beyond the library when you press Enter.** Typing still searches your library at once; External music (from library sources such as the Downloader's) is asked for only when you press Enter (the Search key on phones), instead of after each pause in typing. That keeps the search service from being asked once per word and turning the server away. A line under the results says so, and clicking it searches too. Pasted links search on Enter as well.

## 2.19.1

- **The left side of a shared page never scrolls.** On a computer everything on it always shows: the artwork takes the room that's left, and in a short window it sits beside the title with the player underneath. Open in Axdio and Copy link moved up beside the logo.
- **More controls on shared pages:** shuffle, repeat (all or one), and volume with mute, kept on that device. Keys: Space, ←/→ to seek, ↑/↓ for volume, M mute, S shuffle, R repeat, N and P next and previous. Phones and tablets use their own volume buttons.

## 2.19.0

- **Shared pages, redone.** A shared song, album or artist opens a page that is exactly the window: on a computer the artwork on a stage on the left, with a visualizer around it that moves with the music (bars around the edges of an album's artwork, a ring around an artist's photo, sparks on the beat), and the music around it on the right; on a phone one column, with a small player once the controls scroll away. The backdrop takes the artwork's colours and drifts and breathes with the music. Nothing shows a scrollbar; everything still scrolls.
- **More on each page.** A song's page shows its album, track number, release date, length, quality (FLAC, lossless or not) and plays on this server; an album's the same for the album, with how popular each song is here; an artist's page their numbers (songs, releases, plays, years active, counting up), Popular, the whole discography with Albums / Singles & EPs filters, and the songs they're featured on.
- **Similar music.** Every shared page has similar songs (they play on after the page's own, so a shared song carries on like a radio), more by the artist and the artists fans also like. Similar artists come from featured credits, what listeners here play together, and shared compilations.
- **External music can be shared.** Links to External songs, albums and artists work like the library's (Copy link in the menus, and Share a moment). Whoever opens one can listen on the page, also people who can't use External music in the player. Admins can turn that off: **Features → Share External music**.
- **Volume in full screen.** The full-screen view has its own volume control (with the level in percent), kept in step with the player bar's. Full screen also opens and closes on the first click, and leaving it another way (Esc, F11, the browser's button) closes the view.
- The player bar no longer overlaps itself in narrow windows: the least-used buttons (sing along, listening party, miniplayer, now playing view, devices, the volume slider) step aside as the window narrows.

## 2.18.0

- **Albums show when they came out, not when they were added.** An album's page, discographies and album lists show its release year (from the songs' date tags), and the foot of an album's page the whole release date. "Recently added" still sorts by when songs came into the library. Songs are read once more on the first scan after updating, to get their dates.

## 2.17.1

- The lock screen and notifications get covers in the sizes they ask for (96, 192 or 384 pixels, or the full art), instead of the full art for every size.

## 2.17.0

- **The player opens at once, and without a connection.** A service worker keeps the player itself (its page, scripts, stylesheets and fonts) on each device. Pages still come from the server when it answers within a moment; on a slow or missing connection, the copy kept on the device opens instead, with your library and the songs you saved for offline (which the player already kept). Before, saved songs could only be played offline if the player was already open. Browsers allow service workers on HTTPS servers (and on localhost).

## 2.16.0

- **Covers load much faster, and use far less data.** Song rows, cards and lists were sent every cover at the size it's embedded in the file (often 1000+ pixels and hundreds of KB, for a 48-pixel row). They now get small copies (96, 192 or 384 pixels, a few KB to a few tens of KB), made by the server in the background once and kept with the covers; the first time, the full cover is sent while the copy is made. Big places (an album's header, Now Playing) still show the full art. External artwork comes in smaller sizes for rows and cards, too, and pages take their colour from a small copy.
- **A slow start says why.** When an External song takes more than a couple of seconds to start (the first time it's played), the player says it's getting it ready.

## 2.15.9

- **External artwork shows after the server restarts.** Search results kept from before a restart (or an update) asked for artwork the server no longer knew it had given out, and got none. Artwork addresses now carry the server's signature, so they keep working.

## 2.15.8

- **Searching doesn't wait on itself any more.** External sources are asked once typing pauses, not for every few letters on the way (typing a song's name sent a dozen searches, each making songs ready in the background; on a small server that made the one that mattered wait). The search shows it's looking meanwhile.
- **The player loads faster, and from the browser after the first time.** Its scripts and stylesheets are kept by browsers for a year at each version (a new version has a new address), instead of being checked on every visit; the server works out each file's versioned copy and its compressed copy once, not on every request (it did both for every file of every page load); and they're compressed harder. Fonts and images are kept a week. Static files no longer carry a session cookie, which kept browsers from keeping them.
- **The next External song is all ready before it starts.** The server saves it ahead (it starts at once, seeking included), and the one after it is made ready too.

## 2.15.7

- **The hearts line up.** Every song row has the same place for Get (empty for the library's songs), so the hearts are in one column, External songs or not.
- **Faster:** pointing at (or touching) an External album or artist reads its page ahead, so it opens at once; and an External album or artist page gets its first two songs ready to play as soon as it's open.

## 2.15.6

- **Album and playlist links pasted into search are ready to play too.** Their first three songs are made all ready straight away, and the rest as they play.

## 2.15.5

- **A link pasted into search has its song ready to play.** When the search is a link to a song, the player asks the library source to have all of it ready (`preload(id)`, see PLUGINS.md), so it starts at once when played.

## 2.15.4

- **Searching again finds what wasn't there before.** A search that found nothing outside the library isn't cached any more (on the server or the device), so a link pasted into search, say, finds its song as soon as the library source can read it. Searches cached by 2.15.3 are asked again.

## 2.15.3

- **External music is cached.** What a library source said is kept: by the server for every listener (searches for 15 minutes, artist and album pages and recommendations for an hour), and by each device (searches for 6 hours, the rest for a day), so going back to a search or a page is instant. Cached answers are refreshed in the background once they're 10 minutes old. Artwork is kept on the server's disk (`config/covers/sources`) and in the browser for 30 days.

## 2.15.2

- **External songs liked while signed out go with you.** Signing in adds them to your account, like the library's songs you liked.
- **It's plain that search is still looking.** While the library's results are shown and more are still coming, a banner says so ("Searching for more…"), over placeholder rows that shimmer until the rest is in.

## 2.15.1

- **Liked External songs are on every device.** They're kept with your account, so they're in Liked Songs wherever you sign in. Those liked on a device before this version are added to your account the first time it signs in.

## 2.15.0

- **Liked External songs are in Liked Songs.** A song liked before it's in the library shows in Liked Songs straight away (on this device), and is liked for real once it's in.
- **An artist's page has what the library doesn't.** Under the library's songs and releases, **More songs by** and **More releases by** list the rest of what they made, from the library sources.
- **Recommendations reach beyond the library.** Made for you mixes mix in External songs like theirs, and **More like** and **Something different** on the home page mix in External albums, picked from songs like the ones you listen to. (Library sources can now give songs like a song: `radio(id)`, see PLUGINS.md.)
- **External songs start sooner.** The next two songs up are made ready ahead, and so is a song as the pointer rests on it (or a finger touches it).

## 2.14.7

- **Search shows it's still looking.** While a library source is being searched, the results show a live searching state instead of "No results" (and a moving line above the library's results), until its answers are in.
- **A search for a song puts the song first.** When a song has the name searched for, it's the top result, unless an artist of that name has most of the top songs. Artists are still listed.
- **The heart shows on every song**, not only when the pointer is over it.

## 2.14.6

- **Searching for an artist finds them, whether or not the library has them.** When a library source has the artist, search shows the source's (with all they made, and their own picture), also where the library has only a song they're featured on. Their page links to what the library has with **In your library**.

## 2.14.5

- A library source's switch (**Show <name> in the library**) is with its plugin's own settings, on the plugin's page (for the Downloader: Library > Downloader). A plugin without settings of its own has it under Library scanning on the Maintenance page.

## 2.14.4

- Liking an External song no longer gets it: only **Get** does. A liked one goes into Liked Songs once it's in the library.

## 2.14.3

- **External songs have the heart, where it always is, next to Get.** Liking one gets it into the library, and it goes into Liked Songs once it's in.

## 2.14.2

- **Library sources are on by default.** An admin can still turn one off (**Show <name> in the library**, on the Maintenance page under Library scanning).
- The player doesn't name a source anywhere: its artist and album pages look like the library's, its songs are marked **External**, and a library artist's page links to the rest of what they made with **More releases**.

## 2.14.1

- **A library source's results are part of the search results.** Its songs, artists and albums are in the same Songs, Artists and Albums lists as the library's (after them), instead of sections of their own, and its songs are marked **External**.

## 2.14.0

- **Library sources: music from elsewhere, in the player's own search, artist and album pages.** A plugin can now add a source (a streaming service, say). Once an admin turns it on (**Show <name> in the library**, under Library in the settings), searching shows what the source has after the library's results, or instead of "No results", marked with the source's name. Artists and albums the library doesn't have open in the normal artist and album pages, read from the source.
  - Its songs play right away, streamed from the source through the server, and work like any song: in the queue, the now playing bar, on the lock screen. The first few results, and the next song up, are made ready ahead so they start without waiting.
  - Nothing is saved by playing. **Get** (on songs, albums and artists, when the source's plugin can get them) asks the plugin to bring it into the library. Once it's in, the player reads the library again: it shows up straight away, and a song that's playing becomes the library's copy without stopping.
  - Songs that aren't in the library yet can't be liked, put in playlists or saved for offline, and their plays aren't written into listening history.
  - A library artist's page links to the same artist on the source, for the rest of what they made.
  - Their artwork is fetched by the server, so listeners' browsers don't contact the source's image hosts.
  - For plugin makers: `api.source(...)`, described in [PLUGINS.md](PLUGINS.md#library-sources).

## 2.13.1

- **The library audit no longer stops without saying why, and it goes on by itself when it can.**
  - When the disk Axdio's settings and working files are on gets nearly full (under 1 GB free), Axdio stops its background jobs to keep its database safe. The audit's page just said "Stopped"; now its log and progress line say it was the disk, and the audit goes on where it left off once there's room again (1.5 GB free). The duplicate finder and the fixers say why in their logs too.
  - An audit cut short by a restart (an update, the Restart button, the container restarting) goes on where it left off after the server's first library scan. A re-check skips the songs it already re-checked.
  - Stopping it by hand is noted with who stopped it, and it stays stopped.
  - A song that trips up the audit in an unexpected way is noted in the log, and the audit carries on with the rest instead of ending early.

## 2.13.0

- **Fixed songs go where their tags say.** When the library audit's Fix tags, or Titles & tags, finds that a song is another artist's or on another album, the song now moves into that artist's and album's folder (Artist/Album/song), which is made if there isn't one yet. Before, its tags were fixed but it stayed in the old folder, so an album tagged under the wrong artist stayed there too.
  - Only a song that was filed under its old tags moves; folders an admin arranged by hand stay as they are. A folder that's already there is used however it's spelled.
  - Albums stay together. When most of an album moves, the rest of it follows (even a song that couldn't be verified) and takes the album artist the others were given. A song whose album already lives in the new artist's folder joins it there. When only a few songs of an album were fixed and the album isn't in the new place yet, they stay with it, and the log says so.
  - Lyrics files go along, and so does a cover image once no songs are left. Emptied folders are removed. Likes, playlists, history, the listening log and the audit follow every move, and `config/refiled.json` notes each one.
  - Titles & tags' Undo moves a song back. Songs that moved only because their album did are listed as "Moved with its album", and can be put back too.
- **Songs fixed before this version are filed once**, after the first library scan: those the audit re-tagged, or Titles & tags gave another artist or album.
- **Titles & tags replaces the album details of a song that turns out to be another song** (when its fingerprint says so): the album, album artist, date, track number and the rest, as Fix tags already did. Before, it only filled in the ones that were missing, so the wrong song's album could stay.

## 2.12.0

- **Plugins come from wherever you choose.** Axdio doesn't come with, link to or suggest any plugin. Admins add them on the Plugins page (**Add a plugin**) from:
  - a GitHub, GitLab or Codeberg repository, public or private (with an access token that's kept on the server and never shown again);
  - a link to a .zip or .tar.gz, a file uploaded from the admin's computer, a folder inside the container, or PyPI.
- **Installing is safer.** Before anything is installed, Axdio downloads the plugin and shows what it is, where it's from, who made it and what it will be able to do (run code on the server, add to the player or the admin panel, install Python packages), with a warning. It's installed only after the admin types their password again. Archives are unpacked safely (no links, nothing outside the plugin's folder, size limits), and tokens are never sent to another address.
- **More control over installed plugins:** turn one off without removing it, reinstall it, update it from its repository's release tags (or the newest commit of a branch) by hand or automatically, and remove it along with the Python packages only it needed and, if you want, what it saved. A plugin that can't start, or whose code runs into an error, shows why on the Plugins page.
- **Catalogs:** anyone can publish a list of plugins as a .json file. An admin adds it on the Plugins page, and its plugins show up there, ready to install.
- **Safe mode:** `AXDIO_SAFE_MODE=1` starts the server without loading any plugin, so a broken one can be turned off or removed.
- **Plugins can do much more** (version 2 of the plugin interface; plugins made for version 1 keep working). [PLUGINS.md](PLUGINS.md) is the new guide, and [examples/plugins](examples/plugins) has a complete example and a theme.
  - A plugin can be just a folder with an `axdio-plugin.json`, without Python packaging: a theme can be a single stylesheet.
  - In the player, on phones and computers: pages of their own (`/x/<plugin>/<page>`), menu items, song actions, home cards, settings sections, events (song changes, play and pause, likes, the queue, sign-in), and storage that follows each listener to every device.
  - On the server: routes for listeners or for everyone (not just admins), pages of their own, events (plays, library changes, sign-ins and sign-ups, settings, activity), filters for the pages and settings the player gets, scheduled jobs, a data folder, and helpers for the library, settings, the activity log and notifications.
  - Scripts and styles for the player, the admin panel and shared pages, and settings the player's scripts can read.
- What plugins keep for a listener is included when they download their data, and deleted with their account.
