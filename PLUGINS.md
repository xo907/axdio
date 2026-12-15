# Making Axdio plugins

A plugin adds something Axdio doesn't come with. It can add pages, menu items, song actions, home cards and settings to
the player. It can restyle the player, add pages and tools to the admin panel, and run code on the server with routes,
events, scheduled jobs and storage of its own. Anyone can make one and publish it anywhere. An admin installs it on the
**Plugins** page of the admin panel.

Plugins aren't part of Axdio, and Axdio doesn't check them. A plugin's server code runs inside the server with the same
access as Axdio itself, and its player scripts run in every listener's browser. That's why only admins can install
plugins, and why installing one first shows what it is, where it comes from and what it can do, and waits for the
admin to confirm (with their password too, when **Security → Ask for my password before installing plugins** is on).

- [A first plugin](#a-first-plugin)
- [axdio-plugin.json](#axdio-pluginjson)
- [In the player](#in-the-player)
- [On the server](#on-the-server)
- [In the admin panel](#in-the-admin-panel)
- [Settings](#settings)
- [Themes](#themes)
- [Plugins that are Python packages](#plugins-that-are-python-packages)
- [Publishing and updates](#publishing-and-updates)
- [Catalogs](#catalogs)
- [Found on GitHub](#found-on-github)
- [Publishing to the Store](#publishing-to-the-store)
- [Private plugins](#private-plugins)
- [Safe mode and troubleshooting](#safe-mode-and-troubleshooting)
- [Compatibility](#compatibility)

Two complete examples are in [examples/plugins](examples/plugins):
- [Hello](examples/plugins/hello) uses most of what's described here.
- [Midnight](examples/plugins/midnight) is a theme that's only a stylesheet.

## A first plugin

A plugin is a folder with an `axdio-plugin.json` in it:

```
my-plugin/
├── axdio-plugin.json
├── server.py            (optional: code that runs on the server)
└── static/              (files the browser gets: scripts, styles, images)
    ├── my-plugin.js
    └── my-plugin.css
```

```json
{
  "id": "my-plugin",
  "name": "My plugin",
  "version": "1.0.0",
  "description": "What it does, in a sentence or two.",
  "author": "You",
  "license": "MIT",
  "homepage": "https://github.com/you/my-plugin",
  "axdio": "2.12.0",
  "server": "server.py",
  "app": { "scripts": ["my-plugin.js"], "styles": ["my-plugin.css"] }
}
```

`static/my-plugin.js` adds a page to the player, and a menu item that opens it:

```js
Axdio.plugin('my-plugin', plugin => {
  plugin.page('main', {
    title: 'My plugin',
    render(el) { el.innerHTML = `<h1>Hello, ${plugin.esc(plugin.user()?.name || 'listener')}</h1>`; },
  });
  plugin.menu({ label: 'My plugin', icon: 'spark', run: () => plugin.go('main') });
});
```

`server.py` adds a route the page can call:

```python
from flask import jsonify

def register(api):
    @api.route("hello", access="user")
    def hello():
        return jsonify({"hello": api.user()})
```

To try it, zip the folder. Then on the admin panel's **Plugins** page, choose **Add a plugin → From a file**. While you're
working on it, **From a folder** installs it from a folder inside Axdio's container (mount one in with `-v`). After you
change files, choose **Reinstall** in the plugin's menu. The Plugins page then also says an update is available.

When a plugin is updated to another version, Axdio keeps a copy of the version it replaced (only the last one; for a
plugin from PyPI just its version number). **Go back to …** in the plugin's menu puts it back without downloading
anything and turns automatic updates off for it; the version it left is kept in turn, so the same item goes forward
again. What the plugin saved (`api.data_dir`, its stored values) isn't touched, so a version you go back to has to cope
with what a newer one saved. Removing the plugin removes the kept copy too.

## axdio-plugin.json

| Key | |
|---|---|
| `id` | Required. 1–40 lowercase letters, digits, `-` or `_`. It's in the plugin's addresses and the start of its setting keys, so don't change it later. |
| `name`, `version`, `description`, `author`, `license`, `homepage` | Shown on the Plugins page and before installing. Use version numbers like `1.2.3`. |
| `axdio` | The oldest Axdio it works with, like `"2.12.0"`. Older servers refuse to install it. |
| `api` | The plugin interface it was made for: `2` (the default, Axdio 2.12). |
| `server` | Its server code: a `.py` file, or a folder with an `__init__.py`. Leave it out for a plugin that only changes the player. |
| `module` | For a plugin that's a Python package: the module to load (see [below](#plugins-that-are-python-packages)). |
| `requires` | Python packages its server code needs, as pip writes them: `["requests>=2.31"]`. They're installed into Axdio's plugin environment. |
| `app` | Scripts and stylesheets for the player: `{"scripts": [...], "styles": [...]}`, paths inside `static/`. |
| `admin` | The same for every page of the admin panel. |
| `share` | The same for shared song, album and artist pages (`/track/…`, `/album/…`, `/artist/…`). |
| `admin_pages` | Pages in the admin panel's menu: `[{"id", "title", "icon", "script", "group"}]` ([more](#in-the-admin-panel)). |
| `settings` | Settings shown in the admin panel ([more](#settings)). |

Files in `static/` are served at `/plugins/<id>/<file>`, to anyone who may use the server, except the ones only the
admin panel uses: its admin pages' scripts, what `admin` lists (unless `app` or `share` lists it too) and everything in
`static/admin/`. Those are served to signed-in admins only. Nothing outside `static/` is served, and nothing in it should
be secret.

## In the player

Every script a plugin adds to the player calls `Axdio.plugin(id, setup)`. `setup(plugin)` runs once the player has
started. It runs on phones and computers alike (`plugin.platform` is `"mobile"` or `"desktop"`). Everything below is a
method of `plugin`:

**Adding things**
- `page(id, { title, icon, render(el, params) })` adds a page at `/x/<plugin id>/<page id>`. `render` fills `el`. It
  may be `async`, and may return a function that's called when the listener leaves the page. `params` are the address's
  query parameters.
- `go(pageId = 'main', params)` opens one of its pages. `link(pageId, params)` gives the page's address.
- `menu({ label, icon, run, when })` adds an item to the account menu on computers, and to **Extras** in Settings on
  phones. `when()` can hide it.
- `trackAction({ label, icon, run(songs), when(songs) })` adds an action to songs' menus.
- `homeCard({ label, title, sub, icon, image, color, run, when })` adds a card to the home page. `color` is a CSS
  background, like a `linear-gradient(…)`. Or pass a function that returns the card's HTML.
- `settings({ title, render(el) })` adds a section to the listener's Settings. `row({ title, sub, toggle, onChange,
  button, onClick, value })` makes a settings row in the player's own style.
- `css(text)` adds a stylesheet from a string.

Icons (`icon`) are the names of the player's own: `spark`, `note`, `album`, `person`, `people`, `heart`, `radio`,
`chart`, `trophy`, `compass`, `history`, `gear`, `tune`, `mic`, `chat`, `share`, `queue`, `search`, `home`, `lib`,
`play`, `pause`, `moon`, `timer`, `image`, `flame`, `party`, `karaoke`, `devices`, `key`, `lock`, `shield`, `smile`,
`copy`, `edit`, `trash`, `external` and others in `web/app/core.js`. `icon(name)` gives an icon's SVG for your own HTML
(and passes an `<svg>` string through as it is).

**What the player does**
- `on(event, fn)` returns a function that stops listening. Events:
  - `track (song)`: another song started.
  - `play (song)`, `pause (song)`.
  - `progress ({ time, duration })`: about once a second while playing.
  - `queue ({ next })`: what plays next changed.
  - `like ({ song, liked })`.
  - `route ({ view, params })`: the listener went to another page.
  - `library`: the library changed.
  - `signin ({ username })`, `signout`.
  - `ready ({ platform })`.
- `track()` is the song playing now. `playing()` says whether it's playing.
- `songs()` lists every song in the library. `song(rel)` is one of them.
- `play(songs, start)` plays a list of songs (paths or song objects). `queue(songs, next)` adds songs to the queue.
- `user()` is `{ username, name, avatar }`, or `null` when nobody is signed in.

A song is `{ id, rel, title, artist, album, cover }`. `rel` is its path in the library.

**Its server, and keeping things**
- `api(path, { method, body })` calls the plugin's own routes (`/api/plugins/<id>/<path>`) as the signed-in listener. It
  returns the JSON answer, or throws an `Error` with the server's message.
- `store.get(key)`, `store.set(key, value)`, `store.remove(key)` and `store.all()` keep small things for the listener on
  the server, so they follow the listener to every device. Without an account, they're kept in the browser instead.
  Each value is at most 64 KB, and a plugin can keep at most 200 per listener.
- `config` holds the plugin's settings that are marked `public` ([Settings](#settings)).
- `url(file)` is the address of a file in `static/`.

**Small things**
- `toast(text)` shows a short message.
- `confirm(title, text, { ok, danger })` resolves to `true` or `false`.
- `esc(text)` escapes text for HTML.
- `id`, `name`, `version`.

`plugin.AX` is the player's whole engine (the library, the player, the queue, the listener's data). It's there for what
the methods above don't cover. It changes between Axdio versions, so prefer the methods where you can.

## On the server

Server code is a Python module with a `register(api)` function. Axdio calls it when the plugin is loaded: at start, and
without a restart when the plugin is installed, updated or turned back on. Whatever it registers is removed again when
the plugin is turned off, updated or removed. Put anything to stop (threads, connections) in a module-level
`unregister()` function. Axdio calls it then.

Server code runs in Axdio's process, with Flask and Axdio's own packages available. A folder plugin's server code is
loaded as the package `axdio_plugins.<id>`, with the plugin's folder as the package's folder, so `from . import helpers`
works.

**Routes and pages**
- `@api.route(path, methods=("GET",), access=...)`. With `access="admin"` (the default), the route is
  `/api/admin/plugins/<id>/<path>`, for signed-in admins only. With `"user"` it's `/api/plugins/<id>/<path>`, for
  signed-in listeners. With `"public"` it's the same address, for anyone who may use the server (on a private server,
  that's signed-in listeners). A `<name>` part of `path` matches one segment and is passed to the handler as a keyword
  argument.
- `@api.web(path, methods=("GET",), access="public")` adds a page of the plugin's own at `/plugins/<id>/<path>`, outside
  the player. Files in `static/` are served when no handler matches. A `"user"` page sends visitors who aren't signed in
  to sign in first. An `"admin"` page is for signed-in admins only.
- `api.user()` is the signed-in listener's username in a route (also in a Subsonic app's request, so a source's `ready()` sees who's asking there), or `None`. `api.is_admin()` says whether the request
  comes from a signed-in admin.

Handlers are Flask views: use `flask.request`, and return `jsonify(...)`, a dict, a string or a `Response`. An error in
one answers 500, and it's shown with the plugin on the Plugins page. Plugins that change things through routes used from
the player should accept only POST, PUT or DELETE for that, with JSON bodies.

**Events, filters and jobs**
- `@api.on(event)` runs `fn(data)` in the background when something happens. `data` is a dict with the event's name
  (`event`), its time (`at`) and:
  - `play`: `user`, `rel`, `title`, `artist`, `album`, `duration`.
  - `library`: `added`, `updated`, `removed`, each a list of paths.
  - `signed_in`: `user`, `how` (`password`, `link`, or `device` when another device approved the sign-in).
  - `signed_up`: `user`, `display_name`.
  - `settings`: `keys`, the settings that were saved.
  - `activity`: `kind`, `message`, `who`, `level`, for everything the admin panel's Activity page lists.
  - `youtube_cookies`: `path`, `why`, when fresh YouTube cookies came from the cookie server.
  - Any event another plugin sends with `api.emit(event, **data)`.

  Accept keys you don't use, since events may carry more of them later.
- `@api.filter(name)` changes a value as Axdio makes it: `fn(value, context)` returns the new value. The filters are:
  - `page_html (html, {"path", "page"})`: the HTML of player pages (`page` is `"app"`) and shared pages (`"share"`).
  - `public_settings (settings, {})`: what the player is told about the server at start.
- `@api.every(seconds, first=None)` runs a function every `seconds` (at least 10) in the background.
- `api.hook(name, fn)` answers questions Axdio asks plugins:
  - `busy`: return `True` while the plugin is doing something, so plugins aren't updated underneath it.
  - `stop`: stop what's running (the disk is nearly full).
  - `replace_audio`: the library audit's repairs.

**Storage**
- `api.data_dir` is a folder of the plugin's own in `config/plugins/data/<id>`. It's kept across updates and restarts,
  and deleted only if the admin asks for that when removing the plugin.
- `api.load(name, default)` and `api.save(name, data)` read and write JSON files there.
- `api.user_data(user, key, default)` and `api.set_user_data(user, key, value)` read and write what the plugin keeps for
  a listener. It's the same place the player's `store` uses. It's included when listeners download their data, and
  deleted with their account.

**The library and the rest**
- `api.library()` gives `{path: {"title", "artist", "album", "track_number", "duration", …}}` for every song. Read it,
  don't change it.
- `api.music_dir()`, `api.tags(rel)`, `api.write_tags(rel, values, cover=None)` (FLAC, MP3, M4A/M4B, Ogg Vorbis, Opus
  and WAV; other files are left alone), `api.refresh(rel)` (read a song's file again) and `api.rescan()`.
- `api.setting(key, default)` reads a setting.
- `api.youtube_cookies()` is the path of a cookies.txt for YouTube that Axdio keeps fresh from the admin's cookie server
  (see [tools/youtube-cookies](tools/youtube-cookies)), or `None` when there isn't one. When YouTube asks for bot
  verification or says the cookies are no longer valid, call `api.youtube_cookies_failed(reason)`: it gets fresh ones
  (at most every 10 minutes, and it can take a few seconds) and returns `True` when it's worth one more try. The
  `youtube_cookies` event (`path`, `why`) says fresh cookies came in, so drop anything that kept the old ones.
- `api.log(message, level)` writes to the admin panel's Activity page. `api.notify(title, message)` sends a message to
  the server's Discord or webhook notifications.
- `api.client(script=None, style=None, where="app")` adds a file from `static/` to the player (`"app"`), the admin panel
  (`"admin"`) or shared pages (`"share"`), like the manifest's lists do.
- `api.id`, `api.name`, `api.plugin_version`, `api.axdio_version`, `api.manifest`, `api.dir` (the plugin's own folder).

`api.core` is the server module itself: every function and setting of Axdio. It's there for what the methods above
don't cover. Its names change between versions, so a plugin that uses it should say which Axdio versions it works with.

## Library sources

A plugin can bring music from somewhere else into the player's own search, artist and album pages (Axdio 2.14). Its
songs are shown after the library's, marked with the source's name, and play straight from the source. Nothing is
saved by playing. With a `get` function, each result has a **Get** button that asks the plugin to bring it into the
library.

```python
api.source("far", "Far Away", search=search, stream=stream, cover=cover, album=album, artist=artist,
           get=get, warm=warm, ready=ready)
```

- `source_id` is 2 to 16 lowercase letters and digits, starting with a letter. A song of the source has the path
  `@<source_id>/<id>`. Axdio hands the player's requests for its audio (`/api/stream_path`) and artwork (`/api/cover`)
  to `stream(id)` and `cover(id)`, which return a Flask `Response` (for audio, answer `Range` requests so seeking works).
  Plays of these songs aren't written into listening history.
- Each source is on unless an admin turns it off: **Show <name> in the library**, with the plugin's own settings (the first section it adds),
  else under Library scanning. The
  setting is there only while the plugin is loaded.
- `ready()` says whether the source can be used right now, by whoever is asking: `True`, or `(False, "why not")`.
  Leave it out and it can always be used once it's turned on.
- `search(q)` returns `{"songs": [...], "albums": [...], "artists": [...], "top": item or None}`.
- `album(id)` returns `{"album": album, "songs": [...]}`, and `artist(id)` returns
  `{"artist": artist, "songs": [...], "albums": [...], "singles": [...]}`. Leave them out and results open nothing.
- `get(item)` gets the song, album or artist it's given (the item as the source gave it, with `kind` and `id`). It
  returns `{"message": "what to tell the listener"}`, or a Flask response (an error, say).
- `radio(id)` returns `{"songs": [...]}`: songs like one of the source's songs. The player mixes them into Made for you
  mixes and home recommendations.
- `preload(id)` gets a song all ready to play, when a search was a link to it (it may fetch the whole song). Without
  it, `warm` is used.
- `warm(id)` gets a song ready to start without waiting. The player asks for it for the first few search results and
  for the next song in the queue, at most 3 at a time.
- `song(id)` returns `{"song": song}`: one song, for a shared link to it (Axdio 2.19). Without it, links to the
  source's songs don't open (its albums and artists still do).
- `public()` says whether the source can play for people who open a shared link to its music, whoever they are:
  `True`, or `(False, "why not")`. Without it, `ready()` is asked for them.

Listeners share the source's songs, albums and artists like the library's. Whoever opens a shared link sees its
page and can play it there, also when `ready()` wouldn't let them use the source in the player (an admin can turn
that off: **Share External music**). Similar songs on the page come from `radio`.

In a listening party, a song of the source can be added by listeners `ready()` lets in, and then plays for everyone
in the party, also those `ready()` would turn away (`public()` is asked for them when the source has it). An admin
can turn that off: **External music in listening parties**.

Items are dicts. Ids are 1 to 120 letters, digits, `_`, `.`, `:`, `=` or `-`. The fields the player uses are:
- song: `id`, `title`, `artists` (a list of names), `artist_id`, `album`, `album_id`, `duration` (seconds), `track`,
  `cover` (an image's address), and `rel`, the song's path in the library when it's there already;
- album: `id`, `title`, `artist`, `artist_id`, `year`, `type` (`Album`, `Single`, `EP`), `cover`, and `rels`, the paths
  of its songs in the library;
- artist: `id`, `name`, `cover`, and `songs`, how many of their songs are in the library.

Other fields are kept, and given back to `get`. Songs that are in the library already, and albums and artists the
library has, are shown from the library instead.

## Each listener's own library

Songs a listener brings in are in their own library, not everyone's (Axdio 2.58; an admin can turn it off). A plugin
that saves songs for someone says whom:

```python
with api.acting_for(user):              # new files installed on this thread are that listener's
    install_and_refresh(...)            # c.install_library_file(...) and api.refresh(rel), as usual
api.claim(["Artist/Album/01 - Song.flac"], user)   # or put songs in their library afterwards
api.visible_to(rel, user)               # whether a song is in that listener's library
```

- Only files that are new go to the listener; a file replaced in place keeps its owners.
- Songs saved with nobody named (an admin's download, Discover) are nobody's: listeners find them by searching, and
  they're theirs once they get, like or play them (or everyone's, with the admin setting **Music nobody owns is
  everyone's**). When a listener asked for something with Get, songs by that artist that arrive in the next week are
  theirs even if the plugin doesn't say so.
- Someone signed out (`user` is `None`) has only the songs an admin shared with everyone. Since 2.58.2, music
  nobody owns is nobody's whether or not a source that can Get songs is loaded, once anyone owns a song.
- `api.library()` still has every song. Pick songs for a listener (mixes, recommendations) with `visible_to`.

## In the admin panel

A page in the admin panel's menu comes from `admin_pages` in the manifest, or `api.admin_page(id, title, icon, script,
group)`. `group` is the menu group (`Server`, `Library` or `System`), and `script` is a file in `static/`, served to
admins only (so are files in `static/admin/`, for anything else the page loads). The script draws the page:

```js
AxdioAdmin.page('my-page', async el => {
  const data = await AxdioAdmin.api('/api/admin/plugins/my-plugin/status');
  el.innerHTML = `<section class="card"><div class="card-b">${AxdioAdmin.esc(data.text)}</div></section>`
    + AxdioAdmin.settingsCard('my-plugin');
});
```

`AxdioAdmin` has the admin panel's helpers:
- `api`, `toast`, `fail`, `dialog`, `confirmDlg`, `openMenu`, `every` (intervals that stop when the page changes).
- `settingsCard(sectionId)`, `termLine`, `fillTerm`, `esc`, `ic`, `nf`, `ago`, `plural`, `fmtBytes`, `$`, `$$`, `go`.
- `youtubeCookies(el)` adds the YouTube cookie server's status card and settings to the end of `el`, for pages of
  plugins that reach YouTube.

The admin panel's own pages in `web/admin/admin.js` show how they're used. Scripts in the manifest's `admin` list load on
every page of the panel.

## Settings

A plugin's settings are sections like those of the admin panel, in the manifest's `settings` or with
`api.settings(section)`:

```json
"settings": {
  "id": "my-plugin",
  "title": "My plugin",
  "fields": [
    { "key": "my_plugin_color", "type": "color", "label": "Colour", "default": "#22c55e", "public": true },
    { "key": "my_plugin_limit", "type": "number", "label": "How many", "default": 10, "min": 1, "max": 50,
      "help": "Shown under the setting." }
  ]
}
```

- Types are `bool`, `number`, `select` and `multi` (both with `"options": [["value", "Label"], ...]`), `text`,
  `textarea`, `url`, `code`, `color` and `secret`.
- Keys start with the plugin's id, with `-` written as `_`.
- A plugin without an admin page of its own has its settings shown on the Plugins page.
- On the server, read them with `api.setting(key)`.
- Fields marked `"public": true` also reach the player's scripts, as `plugin.config`. `secret` fields never do.

## Themes

The player's colours are CSS variables. A theme is a plugin with a stylesheet in `app` (and in `share` for shared
pages) that sets them again in `:root`:
- `--bg`, `--panel`, `--elev`, `--elev-2`, `--elev-3`: backgrounds, from the page to raised surfaces.
- `--text`, `--text-2`, `--text-3`: text, from main to faint.
- `--line`: borders.
- `--danger`: warnings.

The accent colour (`--accent`) is chosen by the admin and by each listener, so a theme shouldn't force it.

Any other rule works too, but the player's class names aren't a stable interface.
[Midnight](examples/plugins/midnight) is a complete theme.

## Plugins that are Python packages

A plugin can also be a regular Python package: a `pyproject.toml` that declares an entry point in the `axdio.plugins`
group:

```toml
[project]
name = "axdio-my-plugin"
version = "1.0.0"
dependencies = ["requests>=2.31"]

[project.entry-points."axdio.plugins"]
my-plugin = "axdio_my_plugin"          # plugin id = module
```

Axdio installs it with pip into its plugin environment, with its dependencies, and loads the module named by the entry
point. Its `static/` folder is the one inside the module's folder. Include it with `package-data`. Add an
`axdio-plugin.json` next to `pyproject.toml` for what the manifest describes (settings, scripts, admin pages), and it's
read when the plugin is installed from a repository, a file or a folder.

The module can say which versions it works with:
- `AXDIO_API = 2` is the plugin interface it was made for.
- `AXDIO_MIN = "2.12.0"` is the oldest Axdio it works with.

Packaged plugins can be published on PyPI and installed with `pypi:axdio-my-plugin`.

## Publishing and updates

Put the plugin in a repository on GitHub, GitLab or Codeberg. Axdio installs from a link to the repository.

- **Releases** are tags like `v1.2.0`. Axdio installs the newest tag, and later updates when a newer one appears. Admins
  can have that happen on its own (**Keep it up to date automatically**). Keep `version` in the manifest the same as the
  tag.
- **Without tags**, Axdio installs the newest commit of the repository's main branch, and updates when it changes. A
  link to a branch (`https://github.com/you/my-plugin/tree/dev`) follows that branch.
- **A link to a .zip or .tar.gz** works too. The plugin can be in a folder inside it. When the server that holds the file
  says it changed (its ETag or Last-Modified), that's an update.
- **Files** (**From a file**) are updated by installing the new version's file. Settings, saved data and choices are
  kept.

Axdio looks for new versions once a day (adjustable on the Plugins page). An update is loaded without a restart, once
nothing that uses the plugin is running.

Waiting updates are listed together at the top of the Plugins page, with **Update all**. What each one says under
**What's new** comes from the `notes` of its versions in a catalog (or its GitHub releases when it was found on GitHub),
so write them for the admins who read them there: what changed, in a few lines. A link (.zip) has no version number of
its own; when a catalog lists the plugin from the same link, its `version` is shown.

## Catalogs

A catalog is a list of plugins that anyone can publish as a `.json` file. An admin adds it under **Plugin Store →
Catalogs**, and its plugins show up in the Store, ready to install. Axdio's own catalog is
[catalog/plugins.json](catalog/plugins.json) in Axdio's repository; the Store shows it unless an admin turns it off.

The smallest catalog:

```json
{
  "name": "Someone's Axdio plugins",
  "plugins": [
    { "id": "my-plugin", "name": "My plugin", "description": "What it does.", "author": "You", "license": "MIT",
      "homepage": "https://github.com/you/my-plugin", "source": "https://github.com/you/my-plugin" }
  ]
}
```

`source` is what an admin would paste into **Add a plugin**: a repository, a link to a .zip or .tar.gz, or
`pypi:package-name`. Installing from a catalog still shows what the plugin is and waits for the admin to confirm.

The Store shows more when a catalog says more. All of these are optional:

| Key | |
|---|---|
| `category` | One of `themes`, `player`, `library`, `social`, `admin`, `integrations`, `developer`, `other`. |
| `tags` | A few words people may search for: `["lyrics", "translation"]`. |
| `icon` | A square PNG, JPEG, WebP or GIF (256×256 is plenty). Not SVG. |
| `screenshots` | Up to 8 pictures, in the order they're shown. 1280×800 works well. |
| `readme` | A link to the plugin's README (Markdown). Without one, a GitHub or GitLab repository's own README.md is shown. |
| `featured` | `true` puts it on the Store's front page. |
| `version`, `added`, `updated` | Its newest version, and dates like `2026-12-05`. |
| `axdio`, `axdio_max` | The oldest and newest Axdio it works with. Servers that are too old can't install it; newer ones than `axdio_max` are warned. |
| `api` | The plugin interface it needs (`2`). |
| `size`, `sha256` | The size in bytes and the SHA-256 checksum of the download in `source`. When `sha256` is given, the Store checks the download against it and won't install one that doesn't match. Updates of a plugin installed from the same `source` (automatic ones too) are checked against it as well: for a repository, the checksum of the version whose tag is downloaded; for a link, the newest version's. |
| `adds` | What it adds, as in its manifest: `{"server": true, "app": true, "admin": false, "share": false, "settings": true, "jobs": false, "requires": ["requests>=2.31"]}`. Shown before it's installed. |
| `versions` | Its versions, newest first or not: `[{"version": "1.2.0", "date": "2026-11-28", "notes": "- What changed", "axdio": "2.20.0", "source": "packages/my-plugin-1.2.0.zip", "sha256": "…", "size": 3502}]`. Notes can use `-` lists, `**bold**` and `` `code` ``. A version's `source` and `sha256` are its own download and its checksum. Test versions (`2.0.0-beta.1`, `2.0.0-rc.1`) come before their release; without a `version`, the Store offers the newest release, and test versions are marked and only installed when picked. A plugin installed from an older version's own download is offered the newer ones as updates. |

Links can be relative to the catalog (`"icon": "icons/my-plugin.png"`, `"source": "packages/my-plugin.zip"`). Links
must be `https://`. Pictures and READMEs are fetched by the Axdio server, not by the admin's browser; pictures only when
they really are pictures, at most 4 MB each.

Admins can install any listed version from the plugin's Store page, to go back to an older one. A version needs its own
`source`, unless the plugin comes from a GitHub, GitLab or Codeberg repository (then it's the tag `v1.2.0` or `1.2.0`)
or from PyPI. When the newest version needs a newer Axdio than the server runs, **Install** offers the newest one that
works there. The plugin's `id` in the catalog must be the id in the download, or it isn't installed.

Axdio's catalog holds the example plugins. `python3 catalog/build.py` packs them into `catalog/packages/` and fills in
their version, size, checksum and `adds`; the tests check that it's current.

## Found on GitHub

A plugin doesn't need a catalog to be in the Store. Give its GitHub repository the topic `axdio-plugin` (on the
repository's page, the gear next to **About**), and Stores find it on their own, marked **Found on GitHub**. They look
twice a day, or when an admin presses **Look again**. What the Store shows comes from the repository:

- From `axdio-plugin.json` on its default branch: `id`, `name`, `description`, `author`, `license`, `homepage`, `axdio`,
  `api`, and what it adds (server code, player and admin scripts, settings, Python packages). Without a manifest (a
  plugin that's a Python package), the repository's name, description, owner and license.
- These keys only the Store reads, in the manifest too: `category` (as for catalogs), `tags`, `icon`, `screenshots` and
  `readme` (paths in the repository, like `"icon": "store/icon.png"`), and `axdio_max`. A topic like `axdio-themes` or
  `themes` can give the category instead. Other topics become its tags.
- Its versions are its GitHub releases whose tag is a version number (`v1.2.0`), with their notes; drafts and
  pre-releases are left out. Installing it installs the newest version tag, as **Add a plugin** does.

Forks, archived and private repositories aren't listed. When a catalog lists the same plugin (the same `id`), the
catalog's entry is shown. Nobody checks plugins found this way.

Without an access token, GitHub answers 60 requests an hour from a server. So the Store asks GitHub once for the list
and once for each repository's releases, reads only repositories that changed since it last looked, leaves requests
over for installing and updating plugins, and waits when GitHub asks it to. An admin can add a token under
**Plugins → Updates and the Store** (a fine-grained one without any permissions is enough), or turn the search off.

## Publishing to the Store

There are two ways into Stores, and a plugin can use both:
- **Found on GitHub:** a public GitHub repository with the topic `axdio-plugin` (see [above](#found-on-github)). Nothing
  else is needed; every Store with GitHub search turned on finds it.
- **In a catalog:** a `.json` file you publish anywhere, which admins add (see [Catalogs](#catalogs)). This works for
  GitLab, Codeberg, .zip links and PyPI too, and lets you give checksums.

Before publishing, check it. In the admin panel, **Plugin Store → Making plugins → Check a plugin** takes a link, a file
or a folder, or from a copy of Axdio's repository (with its requirements installed):

```
python3 catalog/check.py path/to/my-plugin
python3 catalog/check.py my-plugin-1.2.0.zip
python3 catalog/check.py https://github.com/you/my-plugin
```

Inside Axdio's container it's `docker exec axdio python3 /app/catalog/check.py /app/config/my-plugin`. Nothing is
installed and none of the plugin's code is run. It says what would stop the plugin from installing (marked **Fix**) and
what the Store would show badly or not at all (**Suggestion**), and gives a catalog entry for it with the download's
size and checksum. It checks:
- the manifest, as installing does: the id, settings keys, files it names, that the server code is there;
- `version` (like `1.2.3`), `name`, `description` (the Store shows 600 characters), `author`, `license`, an https
  `homepage`, and `axdio`, the oldest Axdio it works with;
- `category`, `tags`, the icon (a PNG, JPEG, WebP or GIF in the plugin, square, at most 4 MB) and the screenshots, and
  that there's a README;
- that its Python files compile, and that it holds nothing it shouldn't: `.git`, `__pycache__`, `node_modules`, and key
  or password files (anything in `static/` is served to anyone);
- for a repository: that its newest version tag is the manifest's `version`, and on GitHub that it has the topic.

A plugin that's ready for the Store looks like this:

```
my-plugin/
├── axdio-plugin.json
├── README.md            (shown on its Store page)
├── server.py
├── static/
│   └── my-plugin.js
└── store/               (only for the Store; not served by Axdio)
    ├── icon.png         (square, 256×256)
    └── screenshot-1.png (1280×800)
```

```json
{
  "id": "my-plugin",
  "name": "My plugin",
  "version": "1.2.0",
  "description": "What it does, in a sentence or two.",
  "author": "You",
  "license": "MIT",
  "homepage": "https://github.com/you/my-plugin",
  "axdio": "2.32.0",
  "category": "player",
  "tags": ["lyrics"],
  "icon": "store/icon.png",
  "screenshots": ["store/screenshot-1.png"],
  "server": "server.py",
  "app": { "scripts": ["my-plugin.js"] }
}
```

Then, for each new version:
1. Raise `version` in `axdio-plugin.json`, and `axdio` if it now needs something newer.
2. Check it.
3. Tag it with the same version (`v1.2.0`) and push the tag. On GitHub, make a release from the tag: its notes are what
   admins read under **What's new** before updating, so say what changed, in a few lines. Don't move or reuse a tag:
   admins who installed it, and checksums in catalogs, depend on it staying the same.
4. In a catalog, add the version to `versions` with its notes, and update `version`, `updated`, `size` and `sha256`
   (the check gives them). For a repository, the checksum is of the archive GitHub, GitLab or Codeberg makes of the tag,
   which is what Axdio downloads. Those archives are made on the fly and have changed before, so for checksums that
   always hold, attach a .zip of the plugin to the release and give its link as the version's `source`.

The `id` never changes once a plugin is published: it's how Axdio knows an update is the same plugin, and the start
of its settings keys.

## Private plugins

A plugin can live in a private repository. When adding it, open **It's a private repository** and give an access token
that can read it:
- On GitHub, use a fine-grained personal access token (**Settings → Developer settings → Personal access tokens**), with
  access to only that repository and the read-only **Contents** permission.
- On GitLab, use a token with `read_repository` or `read_api`.
- On Codeberg, use a token with repository read access.

The token is kept in `config/plugins/plugins.json`, readable only by the server's user. It's used only to download that
plugin and check for new versions, and it's never shown again. It's never sent to another address: Axdio drops it when
a download is redirected elsewhere. It can be changed or removed from the plugin's menu. A private plugin can also be
installed from a file, without a token, if it doesn't need updating on its own.

## Safe mode and troubleshooting

- A plugin that can't be loaded (an error in its code, a missing package) is shown on the Plugins page with the error,
  and the rest of Axdio carries on. So are errors in its routes, events, filters and jobs.
- A plugin can be turned off without removing it.
- If a plugin stops the server from starting at all, start it once with the environment variable `AXDIO_SAFE_MODE=1`.
  No plugin is loaded then, and it can be turned off or removed from the Plugins page.
- The server log (**Server logs** in the admin panel) says which plugins were loaded.
- Removing a plugin removes the Python packages only it needed. What it saved is kept unless the admin chooses to delete
  it too.

## Compatibility

This page describes version 2 of the plugin interface (Axdio 2.12). Plugins made for version 1 (Axdio 2.8 to 2.11) keep
working, and can be installed as they are: a package without a manifest or entry point is recognized by its module's
`AXDIO_API` and `register(api)`, and its id is its package name without `axdio-`. Their settings keys aren't checked, and
`api.version` is the interface's version.

The methods of `api` (on the server) and of `plugin` (in the player) are the stable interface: later versions keep them
working, or change the interface's version number. `api.core`, `plugin.AX` and the player's markup and class names are
not stable.
