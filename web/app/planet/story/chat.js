/* Axdio — The planet: what people say when nothing is up. For each: first (when one meets them), and then whatever fits now:
   asleep or awake (their land's instrument), night, rain, song (music plays), any. A string, or a list of lines for one
   go. Nothing comes twice before everything has been said. {song} {artist} {name}: see story/talk.js. */
const LAND = { bram: 'horn', juniper: 'elder', allegra: 'harpa', pim: 'chimes', selene: 'crescent', tilda: 'carillon', bo: 'drum', coda: 'light', kit: 'horn', gil: 'horn', ambrose: 'carillon', sahra: 'drum' };
const SAY = {
  opus: {
    first: [['Opus. Postmaster.', 'I also do the announcements, the clock, and the worrying.']],
    any: ['Letters are like records. Somebody has to be at the other end.', ['I sorted the post by colour today.', 'Nobody noticed. That is how one knows it was done well.'], ['I do not dance.', { act: 'shy' }, 'I hop. At night. When the post is done.'], 'Eight instruments, eight keepers, one postmaster. You see how the work is spread.', ['If you lose your friends: the map.', 'If you lose the map: up is where the Horn is.'], 'A parcel came for you. It was empty. Somebody just wanted to send something.'],
    night: ['Owls are at their best now. So are the stamps: they glow a little.', 'I read the unsent letters at night. Somebody should.'],
    song: [['{song}.', 'I would have chosen it myself. I did not. But I would have.'], 'If you tell anyone that I hum along to {artist}, I shall deny it in writing.'],
    rain: ['Rain is only post for the ground.'],
    awake: ['I moved my desk to the window. One hears the Horn better there.', 'The clock is right again. It says it was never wrong, but we both know.'],
  },
  bram: {
    first: [['HELLO!', { act: 'shy' }, 'Sorry. Hello.', "It's the Horn. One gets used to shouting. I'm Bram."]],
    any: ["Bears can't whistle. It's a great sadness. We don't talk about it.", 'If you lean on the brass at noon, it hums against your back.', ['Somebody asked me once what the Horn is for.', { act: 'think' }, 'I said: for that. And pointed at everything.'], ['WHAT?', "Oh. You didn't say anything. That's all right too."]],
    asleep: ['It used to reach the sea. Now it reaches my elbow.', 'I polish it every day. In case.'],
    awake: [['DID YOU HEAR IT?', 'Of course you did. Everybody did.'], ['I cried a little on Tuesday.', 'It was a C major.'], ['The swallows came to visit.', 'They brought somebody.']],
    night: ['Sometimes I sleep inside it. The dreams are louder.'],
    song: [['This one has a horn part.', { act: 'think' }, 'Well. It does now.'], 'Put {artist} on again some time. The Horn stands up straighter.'],
  },
  juniper: {
    first: [['...', 'Oh. You stopped.', 'Most people walk past.', "I'm Juniper."]],
    any: ['If you stand still long enough, the wood stops waiting for you to go.', ['Moss grows on whoever is patient.', { act: 'shy' }, 'I have quite a lot of it.'], ["The mushrooms aren't shy. They're only short."], 'I once talked to eleven people in one day. I slept until spring.', 'Trees say one word a year. This year it was "still". They may have meant both kinds.'],
    asleep: ["The Elder Tree breathes. It just doesn't say anything with it.", ['Listen.', { wait: 1.4 }, 'You see.', "That's what's missing."]],
    awake: ['She sings in her sleep now. In the best voice.', ['People come here to listen.', { act: 'shy' }, "It's all right. They whisper."]],
    night: ['The glow-worms take turns. I made them a list.'],
    song: ['The leaves know this one. Look up.', 'She likes {artist}. She dropped a branch. A small one. A nice one.'],
  },
  allegra: {
    first: [['Hello hello you came all the way up here in those shoes I love it', 'Allegra by the way and that down there is everything isn\'t it something']],
    any: ['Falling is only dancing with a longer wait before the last step', 'I had a plan today and then there was a ledge and now I have a different plan', ['You know what they say about goats', 'No me neither nobody ever gets up here to tell me'], 'If your knees shake that is the mountain saying hello', 'I sat down once in the spring I did not care for it'],
    asleep: ['The strings hang there like washing nobody comes for it breaks my heart also I tripped over one', 'It is so quiet up here I can hear my own hooves disagreeing'],
    awake: ['Listen to her listen to her I run along the top string every morning don\'t tell Bram', 'You can slide on the strings now from here to anywhere hold on and shout I always shout'],
    night: ['The stars are only two more ridges I have counted'],
    song: ['This song is exactly as long as the way down I have tried it'],
  },
  pim: {
    first: [['You may come closer.', 'On the second beat.', { act: 'bow' }, 'Maestro Pim.']],
    any: ['Snow falls in four four. Hail, I regret to say, is free jazz.', 'I conducted an avalanche once. It rushed.', ['Your scarf is flat.', 'Not the pitch. The scarf.'], ['I am not small.', 'I am far away with great dignity.'], 'One waits for the last note to end. Then one waits a little longer. That is the music.'],
    asleep: ['I have conducted this silence for years. It is excellent. But long.'],
    awake: ['They came in on time. All of them. I had something in my eye. It was ice.', 'You strike cleanly. I shall say so once.'],
    night: ['The aurora is late. I have spoken to it.'],
    song: ['{song}. Hm. The tempo is brave.', 'Who chose {artist}? I should like to shake their flipper.'],
  },
  selene: {
    first: [['You are...', { act: 'yawn' }, '...early.', { wait: .6 }, 'Or it is late. Selene.']],
    any: [['That star over there...', { wait: .9 }, { act: 'yawn' }, '...I will tell you tomorrow.'], 'I named a star after a sandwich once. It was a long night.', ['People say the sun is nice.', { wait: .7 }, 'I believe them.'], 'Lie down when you look up. Otherwise the neck does all the astronomy.', ['What I said yesterday...', '...was "yes".']],
    asleep: ['The Crescent is asleep on the shore. I tried singing. Then I was asleep on the shore.'],
    awake: ['It hangs where it belongs. I waved. It is a moon, so it takes a while.', 'You can jump twice now. Do it over the lake.'],
    song: ['The glowing ones open wider for {artist}. I wrote it down. Somewhere.'],
  },
  tilda: {
    first: [["I'm just about to go home.", "I've been just about to go home since the sun stopped over there.", 'Tilda!']],
    any: ['Dinner is at seven. It has been ten to seven for thirty years.', 'Everything looks good in this light. Even turnips. Especially turnips.', ['Do you know what I do when I have time?', { wait: .7 }, 'Me neither.'], 'Wheat is the only crowd that sways together without being asked.', 'I run everywhere. Then I wait. Then I run because I waited.'],
    asleep: ["The big bell won't ring unless the small ones start. It's shy. Four tonnes, and shy."],
    awake: ["Now that it rings the hours, I know exactly how late I am.", "The balloons are up! Ambrose isn't. But the balloons are."],
    song: ['This one always makes me think of Sundays. It might be Sunday.'],
  },
  bo: {
    first: [['One, two, three:', { act: 'cheer' }, 'HELLO!', "I'm Bo. That's two letters. I'm saving up for two more."]],
    any: ['There are four kinds of people. Four!', 'The dunes move one step a year. I dance with them. Slowly.', ['My poncho was my brother\'s.', 'He got bigger. I got the poncho.'], "If you stamp and nothing happens, it wasn't on the beat. Or it was Thursday.", 'My ears are not too big. My head is still coming.'],
    asleep: ["I'm not heavy enough. I ate eleven buns. Still not heavy enough."],
    awake: ['BOOM! Ha! I say that now. I say it a lot. BOOM!', "Jump on any skin you find. They're all cousins."],
    night: ['The sand sings at night. Badly! But it tries.'],
    song: ['This has a good two and a really good four.', 'If {artist} ever comes by, tell them I can start on Monday.'],
  },
  coda: {
    first: [['Captain Coda.', 'Forty years at sea, and not once did I', { wait: .9 }, 'Anyway.']],
    any: [['It was a night as black as a boot, and out of the water came an enormous', { wait: 1 }, 'Tea?'], ['The whale looked at me. I looked at the whale. And it said', { wait: 1 }, 'You had to be there.'], ['There is only one thing a sailor must never forget, and that is', { wait: 1 }, { act: 'think' }, "It'll come back to me."], 'Tide goes out, tide comes in. Best rhythm section I ever had.', "My moustache tells the weather. Today it says: moustache."],
    asleep: ['A lighthouse with no song is only a tall lamp.'],
    awake: ['Basso asked after you. He says hello. It takes him about an hour.', ['I finally know how my stories end.', { wait: .8 }, 'With']],
    song: ['The waves are half a beat behind {song}. They always are. That is their charm.'],
  },
  merino: {
    first: [["It's all wool.", "Don't ask whose.", { act: 'shy' }, 'Merino. Come in, turn round, arms up.']],
    any: ['A good coat is a hug that kept its shape.', 'Mix your patterns. Life did, and look at the seaside.', ['You have good shoulders.', 'I say that to everybody. It is always true.'], 'Buttons are only full stops for shirts.', 'If it itches, it is thinking of me.'],
    song: ['{artist} should wear stripes. I feel strongly about this.'],
    night: ['I sew better at night. Fewer opinions about.'],
  },
  dusty: {
    first: [["If it's got a hole in the middle, I've got a story about it.", 'Dusty. Nothing here is for sale.']],
    any: ["B-sides are where bands hide what they mean.", ["This one's a first pressing.", 'This one\'s a second pressing.', "This one's a plate. Sorry."], 'I wash my hands before I touch a sleeve. And after. And in between.', "Twenty-four lost ones out there. I can hear them not being played.", "Never trust anyone who puts the needle down in a hurry."],
    song: [['{song}?', { act: 'headbob' }, "Wait for the bit after the bit."], "I've got {artist} filed under 'keep'."],
    night: ["The shop's open. The shop's always open. I live in it."],
  },
  crema: {
    first: [['Sit wherever the sun is.', 'Crema. I already know what you are having.']],
    any: ['You look like somebody who had a long week and a good Tuesday.', 'Slow coffee, slow songs. Everything else can hurry somewhere else.', ['The secret is waiting.', 'Not doing anything while you wait. Only waiting.'], 'Last time you came in you smiled at the spoon. I remember that.', "Somebody left a book here in spring. I'm on page forty. Don't tell me."],
    rain: ['Rain outside, milk inside. I would not change a thing.'],
    song: ['I grind the beans in time. {song} makes it a fine espresso.'],
  },
  rye: {
    first: [['You! You look like you could use a bun!', { act: 'laugh' }, "I'm Rye. Everybody could use a bun."]],
    any: ['The hole in the middle is the best part. It weighs nothing!', 'I get up at four. The dough gets up at five. Lazy.', "Flour on the nose means it's going well.", ['I had a dream about bread.', 'I have the same dream every night.', "It's great!"], 'Bite, chew, dance. In that order. Ask me how I know.'],
    song: ["I kneaded a whole batch to {song}. You can taste the drums."],
    night: ["Smell that? That's tomorrow."],
  },
  spruce: {
    first: [['Hold still.', { act: 'measure' }, 'Hm. A size five, with a good ring to you.', 'Spruce. I make instruments.']],
    any: ['Measure twice. Then measure the thing you measured it with.', 'Every tree is an instrument that has not been asked yet.', ['This one took eleven years.', 'Ten of those I was looking for the pencil.'], 'You can hear a wrong screw. It sounds like a lie.', 'Teeth are only chisels you cannot lend.'],
    song: ['That guitar on {song}: maple. You can hear it wants to go outside.'],
  },
  static: {
    first: [["You're live on Radio Groove! The only station, and the best! Best!", "I'm Static! What's your name? Doesn't matter! We love you! You!"]],
    any: ['Traffic: none! Weather: some! Weather!', 'We play what the party plays! Because we have no choice! Choice!', 'Our listener writes in! Hello, listener! Listener!', ['And now: a minute of silence.', { wait: 1.6 }, "That's all I can manage! Manage!"], 'If you find an antenna, say something nice into it! Into it!'],
    song: ['That was, is and will be {song}! By {artist}! Artist!', "Number one again this week: {song}! It's a short list! List!"],
    night: ['This is the night programme! I only shout with one wing! Wing!'],
  },
  gil: {
    first: [['Gil.']],
    any: ['Fish.', ['Yes.', { wait: 1.5 }, 'No.'], 'Hm.', ['The float goes down when you stop looking.', { wait: 1 }, 'That was a lot of words.'], 'Shh.'],
    rain: ['Good.'], awake: ['Heard it.'], night: ['Better.'], song: ['Nice song.'],
  },
  kit: {
    first: [["Are you from the SKY?", "I'm Kit! I'm seven! I had a kite and a plan!", 'Now I have two plans!']],
    any: ['I fell off that rock and that rock and THAT rock!', 'When I grow up I want to be a hill!', "Bet you can't roll all the way down! I can! I was sick!", ['Do you want to see something?', { wait: .8 }, "I don't have anything. I just wanted to know."], "My knee looks like a map. That's the sea!"],
    night: ["I'm allowed up until the song is over! ANY song!"],
    awake: ['The Horn went so loud my kite stood UP!'],
  },
  ambrose: {
    first: [['Ambrose. Balloonist.', { act: 'shy' }, 'On the ground, mostly. Somebody has to hold the rope.']],
    any: ['People ask what it is like up there. I ask them back.', 'Heights are fine. It is the distance to the bottom that I dislike.', ['The basket holds four.', 'Or me and a picnic.'], 'I painted them all myself. From below. That is why the bottoms are so nice.', 'My grandmother flew over the volcano. She came back with a tan and one eyebrow.'],
    awake: ['They go everywhere now. I wave every time. It is quite tiring. It is lovely.'],
    night: ['One can light them from inside. Then I pretend they are lamps, and I am brave.'],
  },
  sahra: {
    first: [['Sit. The first glass is for the road behind you.', { act: 'pour' }, 'I am Sahra. This is all the shade there is, and you are welcome to it.']],
    any: ['The second glass is for the road ahead.', ['The third glass is for the story.', { wait: .8 }, 'You will have to bring one.'], 'The desert is not empty. It is only polite, and lets you go first.', 'Mint grows anywhere somebody forgets to be in a hurry.', 'Camels remember every song they ever walked to. Ask one to hum.'],
    night: ['Now you see why nobody here needs a ceiling.'],
    song: ['The water dances to {song}. Look at it. No, softly.'],
  },
};
const pick = l => l[Math.random() * l.length | 0];
export function chat(w, story, p) {
  const s = SAY[p.key]; if (!s) return ['Hello.']; if (!story.s.met[p.key]) return s.first[0]; const said = p.said ||= new Set(), g = LAND[p.key] || 'horn', now = ['any', w.awake(g) ? 'awake' : 'asleep']; if (w.sunUp < -4) now.push('night'); if (w.music.on && w.music.song?.title) now.push('song'); if ((w.weather.rain || 0) > .3) now.push('rain');
  const all = k => (s[k] || []).filter(l => !said.has(l)), fresh = now.slice(1).flatMap(all), rest = all('any'); if (!fresh.length && !rest.length) { said.clear(); return chat(w, story, p); } const l = fresh.length && Math.random() < .6 || !rest.length ? pick(fresh) : pick(rest); said.add(l); return Array.isArray(l) ? l : [l];
}
