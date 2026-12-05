// ─────────────────────────────────────────────────────────────
//  EDIT ME! Everything personal on the site comes from here.
//  Leave a field empty ("" or []) and the site simply leaves it out — nothing is invented to fill the gap.
// ─────────────────────────────────────────────────────────────
window.SITE = {
  name: "AlThePal",               // account name: logon, Start menu, user folder, Command Prompt
  handle: "althepa1",             // not shown on the desktop right now (the profile pill shows only the name)
  avatar: "",                     // e.g. "assets/avatar.jpg" — leave "" to keep the flower account picture

  // The glossy orb shortcuts in a row under the profile pill (the first four, in this order; open in a new tab), and
  // the user folder's Links. `icon` is the picture from assets/icons: the orb-* set was made with the Frutiger Aero
  // icon generator (imageonlinetools.com, "Glass rim" with a slightly bigger logo and crisper gloss; the Twitter bird
  // is the classic logo from Simple Icons, fed in as a custom SVG with the same settings in Twitter blue #1da1f2).
  // A link left empty ("") is left out until it's filled in.
  links: [
    { name: "Instagram", url: "https://www.instagram.com/althepa1", icon: "orb-instagram" },
    { name: "Twitter", url: "https://x.com/althepa1", icon: "orb-twitter" },   // classic bird; "orb-x" has the X logo
    { name: "Discord", url: "https://discord.com/users/197114701186990080", icon: "orb-discord" },
    { name: "Spotify", url: "https://open.spotify.com/user/22m5aovxag372tax5wtnsksti", icon: "orb-spotify" },
  ],

  // Optional note that Notepad opens with until a visitor types their own (which is saved only in their browser).
  note: "",

  music: {
    // The desktop playlist, in play order. It starts by itself when you reach the desktop and loops back to the top.
    // Leave it empty to fall back to the three original built-in ambient tracks.
    // `gain` (0–1) evens out loudness between songs: they're mastered at very different levels, so each is turned
    // down to match (measured average loudness → about -26 dB). New songs without one play at 0.4; lower it if a
    // song is still louder than the rest, raise it toward 1 if it's quieter.
    tracks: [
      { title: "Aquatic Ambience", artist: "Scizzie", src: "assets/music/scizzie-aquatic-ambience.mp3", gain: 0.44 },
      { title: "Dire, Dire Docks", artist: "Super Mario 64", src: "assets/music/super-mario-64-dire-dire-docks.mp3", gain: 0.43 },
      { title: "Lease", artist: "Takeshi Abo", src: "assets/music/takeshi-abo-lease.mp3", gain: 0.4 },
      { title: "波", artist: "Webinar", src: "assets/music/webinar-nami.mp3", gain: 0.51 },
      { title: "Main Menu", artist: "Wii Party", src: "assets/music/wii-party-main-menu.mp3", gain: 0.38 },
      { title: "Mii Maker (Lofi Mix)", artist: "Wii U", src: "assets/music/wii-u-mii-maker-lofi.mp3", gain: 0.17 },
      { title: "Logging In", artist: "xploshi", src: "assets/music/xploshi-logging-in.mp3", gain: 0.34 },
      { title: "Lotus Waters", artist: "Yume 2kki", src: "assets/music/yume-2kki-lotus-waters.mp3", gain: 1 },
    ],
  },

  // Shown in Windows Photo Gallery and the Pictures folder, e.g. { src: "assets/photos/beach.jpg", caption: "Summer '24" }
  photos: [],
};
