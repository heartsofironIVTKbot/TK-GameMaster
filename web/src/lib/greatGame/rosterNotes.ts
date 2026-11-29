/**
 * What the roster document (Niko's "Great Game 2026" Google Doc) says about
 * each player, by Discord id: the one-line note next to their name and their
 * content-creator channel. The front page's roster shows it under each card.
 * Who plays comes from the event itself (people swapped in from Controls show
 * up there); this only adds the words. Someone not listed here simply gets no
 * note, and a channel set on the event wins over the one here.
 */
export const GG_ROSTER_NOTES: Record<string, { note: string; channel?: string }> = {
  // Captains.
  "1037426837283946496": { note: "Content Creator (SP/MP)", channel: "https://www.youtube.com/@segl99" }, // segl
  "277129105269325824": { note: "Content Creator (MP)", channel: "https://www.twitch.tv/nayflive" }, // nayf
  "199959678023630848": { note: "Content Creator (MP)", channel: "https://www.youtube.com/@BenkkuProductions" }, // Benkku
  "1193936161576583171": { note: "Trusted TK member" }, // Chickenlittle
  "271983398333972486": { note: "Trusted TK member (OG)" }, // SilasPT
  "479174898946801665": { note: "Trusted TK member" }, // Kitty
  "687304712562671646": { note: "Trusted TK member (OG)" }, // Jibril
  // Vice-captains.
  "459102057295642664": { note: "Content Creator (SP/MP)", channel: "https://www.youtube.com/@OttovonBiscuit" }, // Otto von Biscuit
  "446764730124730379": { note: "Content Creator (SP)", channel: "https://www.youtube.com/@TheJohnParker117" }, // John Parker 117
  "253239297384120321": { note: "Content Creator (SP/MP)", channel: "https://www.youtube.com/@testwill23." }, // Testwill
  "1057220083002392598": { note: "Content Creator (KR)", channel: "https://www.youtube.com/@StalionJosepher" }, // Kaguya
  "333705352413577226": { note: "Content Creator (SP)", channel: "https://www.youtube.com/@sejozwak" }, // Sejozwak
  "525062558185685000": { note: "Content Creator (FM)", channel: "https://www.youtube.com/@CryptidMeow" }, // Cryptid
  "816458569113272400": { note: "Content Creator (SP/MP)", channel: "https://www.youtube.com/@cozy-9131" }, // Cozy
  // Recruits.
  "435843293620994065": { note: "Trusted TK member + Mod Developer" }, // Adds
  "294824001111588864": { note: "Trusted TK member + Mod Developer" }, // Fox
  "344855662750203915": { note: "TK Manager + Mod Developer" }, // Joeee
  "363348819489980419": { note: "1st TK Championship winner" }, // Espanhol
  "512707638698442765": { note: "2nd TK Championship winner" }, // Lord
  "422773295759491078": { note: "Community Assistant + Senior Host" }, // Dhizzle
  "563364580105912330": { note: "Trusted TK member" }, // R4ge
  "437199345918672896": { note: "The OG" }, // Purin
  "175310262310535168": { note: "Former Champion" }, // Matty
  "711691175513555014": { note: "Good Guy" }, // Baelor
  "1263927143163760652": { note: "Trusted Bro" }, // Fifi
  "379985848369676298": { note: "Old School Bro" }, // Marcel
  "372430615393337354": { note: "Trusted member + TK Partner" }, // Bigfrog
  "224284445769859072": { note: "The OG, played the first Great Game" }, // M7md
  // Reserves (shown if one is swapped in).
  "1143460292479696947": { note: "Trusted TK member" }, // Darkman
  "217233517829029888": { note: "OG of HOI4, played the first Great Game" }, // Mumiago
  "806255408284303442": { note: "Trusted TK member" }, // Willmanmax
  "1079095907989069846": { note: "Trusted TK member" }, // Crunchypudding
  "1406395305489989784": { note: "Trusted TK member" }, // Bilge
  "323039424944275458": { note: "Content Creator", channel: "https://www.youtube.com/@sumzer_0" }, // SumZer0
};
