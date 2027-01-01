'use strict';

// Surface uncaught client errors on-screen so they aren't silent (diagnostic).
// Nov 3, 2026: Dannel's iPad showed "⚠ Script error." during a close. That
// text is what Safari reports for an error thrown by a script from ANOTHER
// origin (a Safari extension's content script, an in-app browser's injected
// code): no file, no line, no detail. Our page loads only /app.js, so such an
// error is never ours and must not overwrite the game's status line. Only
// errors from this page's own scripts are shown, with their file:line.
function isOwnClientError(e) {
  if (!e) return false;
  const msg = String(e.message || '');
  if (/^script error\.?$/i.test(msg.trim())) return false; // opaque cross-origin
  const file = String(e.filename || '');
  if (!file) return false; // no source: injected / extension code
  try { return new URL(file, location.href).origin === location.origin; } catch (_) { return false; }
}
function reportClientError(e) {
  try {
    console.error('uncaught', e && e.message, e && e.error, e && e.filename);
    if (!isOwnClientError(e)) return false;
    const box = document.getElementById('status') || document.body;
    const where = e.lineno ? ` (${String(e.filename).split('/').pop()}:${e.lineno})` : '';
    const msg = '⚠ ' + (e.message || e.error || 'client error') + where;
    if (box && box.textContent !== msg) box.textContent = msg;
    return true;
  } catch (_) { return false; /* never let the error reporter itself throw */ }
}
window.addEventListener('error', reportClientError);

// Chinchon browser client. Talks to the server via fetch and renders state.
// State lives server-side; we only ever send our seat's actions.


// ----------------------------------------------------------- i18n
const I18N = {
  en: {
    title: 'Play Chinchón Online',
    joinLobby: 'Join lobby',
    goToLobby: 'Go to Lobby',
    playNowGuest: 'Play Now as a Guest',
    guestGuidedHand: 'Guided hand',
    guestGuidedHint: 'Learn as you play',
    guestRegularHand: 'Regular hand',
    guestRegularHint: 'Jump straight into a match',
    yourName: '@user or email',
    createRoom: 'Create room',
    gameModeLabel: 'Game mode',
    modeClassic: 'Classic',
    modeMinus10: 'Minus 10',
    modeChinchon: 'Chinchon',
    modeOneKillerRound: 'One Killer Round',
    killerModeHint: '1 round. Only a 7-card Chinchon closes. Winner takes 250 XP; everyone else gets 0.',
    modeSmokingBreak: 'Smoking Break',
    modePoker: 'Chin-Poquer',
    modeExplainPoker: '5-hand ticket run: 1,000 chips, ante 50, opening bets, one mid-hand raise, lowest leftover wins the pot. 3 free tickets a day.',
    pokerTicketsLeft: '{n}/3 free tickets today',
    pokerGuestPrompt: 'Sign up for a free account to play Chin-Poquer with free Tickets and Chips.',
    pokerNoTickets: "Out of today's free tickets — refills tomorrow.",
    pokerPot: 'Pot {n}',
    pokerCheck: 'Check',
    pokerCall: 'Call',
    pokerRaise50: '+50',
    pokerRaise100: '+100',
    pokerAllIn: 'All-In',
    pokerFold: 'Fold',
    pokerRaise: 'Raise',
    pokerFolded: 'Folded',
    pokerAllInPill: 'All-In',
    pokerKnockout: 'KNOCKOUT!',
    pokerRunSummary: 'Chin-Poquer Run Summary',
    pokerPlayAnother: 'Play another run',
    pokerWeeklyBoard: 'Weekly Chin-Poquer Leaderboard',
    pokerCareerKo: 'Career knockouts',
    pokerHandKo: 'Knockouts this run',
    pokerFinalStack: 'Final chip stack',
    pokerNewBest: 'New personal best',
    pokerNewWeekBest: 'New weekly best',
    pokerClassicDeck: 'Card deck: Classic',
    pokerClassicDeckNote: 'Chin-Poquer uses the Classic deck for now.',
    pokerHandSize: 'Hand size',
    pokerHand5: '5 cards',
    pokerHand7: '7 cards',
    pokerBadge5: 'Chin-Poquer · 5 cards',
    pokerBadge7: 'Chin-Poquer · 7 cards',
    pokerShowdown: 'Showdown',
    modeExplainClassic: 'Standard family rules — close at leftover ≤ 5, clean close −10, Chinchón wins the match, out at 101.',
    modeExplainMinus10: 'Clean −10 closes only, out at 51, reach −50 to win; bad close exposes your hand.',
    modeExplainChinchon: '7-card Chinchón closes only (scores 0, no lay-offs), out at 76; bad close exposes your hand.',
    modeExplainOneKillerRound: '1 round. Only a 7-card Chinchón closes. Winner takes 250 XP; everyone else gets 0. Premier Pass to host; anyone can join by invite or Quick Play.',
    modeExplainSmokingBreak: 'Classic rules with a 17-second turn clock that starts on your turn, out at 51 — fast-paced turns.',
    smokingBreakBanner: 'Smoking Break · Out at 51 · 17s turns',
    feltRulesSmokingBreak: 'SMOKING BREAK · Classic rules · Out at 51 · 17s turns',
    feltRulesMinus10: 'MINUS 10 · Close -10 only · Lay off on melds (not -10) · Win -50 · Out +51 · False close exposes hand',
    feltRulesChinchon: 'CHINCHON · Close with Chinchon only (0 pts) · No lay-offs · Out +76 · False close exposes hand',
    feltRulesKiller: 'ONE KILLER ROUND · Close with Chinchon only · 1 round · Winner takes 250 XP',
    xpToWin: '{n} XP to win',
    xpToWinKiller: '250 XP to win',
    falseCloseToast: '{name}: false close',
    tiebreakRound: 'Tiebreaker round',
    createRoomBtn: 'Multiplayer',
    quickPlay: 'Quick Play',
    quickPlaySub: 'Fast match with anyone',
    createRoomSub: 'Make a room for friends',
    soloSub: 'Play against bots',
    joinCodeSub: 'Use a friend\'s room code',
    quickPlayOpen: '{n} open hosted seats',
    quickPlayEmpty: 'No open hosted tables right now — start a solo game, host your own table, or try again in a moment.',
    quickPlayFail: 'Could not join a table. Try again.',
    shuffledPlay: 'Shuffled Play',
    redTableBtn: 'The Red Table',
    shuffledPlayLocked: 'Premier Pass members only',
    shuffledPlayFailed: 'Could not open The Red Table. Try again.',
    shuffledPlayExplain: 'Red Hot table (Premier Pass): random mode, deck, card back, seats (live players + bots), outing point (45–126), and 500–1,500 XP to win. Host gets 1 free re-shuffle in the waiting room. If the host leaves, the table closes and other players return to the lobby with no XP lost. Catch: -250 XP if you abandon mid-match. Premier Pass only.',
    shuffledReshuffle: 'Shuffle again (1 free)',
    shuffledHostLeft: 'The host left the Red Table. You were returned to the lobby with no XP lost.',
    shuffledPlayInfo: 'About The Red Table',
    shuffledPlayWait: 'Waiting for at least 1 more live player...',
    shuffledStartFill: 'Start & fill with bots',
    shuffledPlayRoll: 'Rolled {mode} · {deck} · {table} · Out {score}',
    passBadge: 'Premier',
    shuffledOutAt: 'Out {n}',
    shuffledAbandonWarn: 'Leaving an active Shuffled Play match costs 250 XP.',
    shuffledAbandonNote: 'Leaving an active match costs 250 XP.',
    shuffledFeltTitle: 'Red Hot',
    shuffledFeltLive: '{h} live · {b} bots',
    shuffledFeltOut: 'Out at {n}',
    shuffledFeltAbandon: '-250 XP if abandoned',
    shuffledFeltModeClassic: 'Classic',
    shuffledFeltModeMinus10: 'Minus 10',
    shuffledFeltModeChinchon: 'Chinchón',
    redHot: 'Red Hot',
    shuffledDiffEasy: 'Easy',
    shuffledDiffNormal: 'Normal',
    shuffledDiffHard: 'Hard',
    shuffleRevealDeck: 'Card deck',
    shuffleRevealBack: 'Card back',
    shuffleRevealBots: 'Bots',
    shuffleRevealLive: 'Live players',
    shuffleRevealOut: 'Points to be out',
    shuffleRevealXp: 'Winning XP',
    shuffleRevealLiveN: '{n} live',
    shuffleRevealBotsN: '{n} bots · {diff}',
    roomCode: 'Room code:',
    copy: 'Copy',
    copyLink: 'Copy link',
    share: 'Share',
    // In-game tag (Nov 3, 2026): past the waiting room the code is just the room's name.
    roomNameLabel: 'Room:',
    voiceLinkLabel: 'Voice chat link (optional)',
    voiceLinkSave: 'Save',
    voiceLinkSaved: 'Voice call',
    voiceLinkNone: 'No voice call link yet.',
    joinVoiceCall: 'Join voice call',
    joinCall: 'Join call',
    addCallLink: 'Add call link',
    changeCallLink: 'Change link',
    idleRemoved: 'You were idle in the lobby for 30 minutes, so you were taken out. Enter your name to come back.',
    joinRoom: 'Join room',
    waitingRoomCode: 'Join with Code',
    player: 'Player',
    gameOver: 'wins!',
    yourTurn: 'Your turn',
    waiting: 'Waiting for others…',
    deadwood: 'leftover',
    stock: 'Stock',
    discard: 'Discard',
    yourHand: 'Your hand',
    roomChat: 'Room chat',
    quickNote: 'Quick note to the table…',
    reshuffle: 'Stock reshuffled',
    close: 'Close',
    makeMeld: 'Lay',
    notMeld: 'Those cards don\'t make a group',
    discardClose: 'Discard & close',
    discardPlain: 'Discard',
    closeThrowNo: 'Throwing this doesn\'t close',
    confirmMelds: 'Confirm',
    cancel: 'Cancel',
    pickOneDiscard: 'Select one card to discard',
    closeDiscardTag: 'Discard',
    closingBadge: '🔒 Closing…',
    needMeld: 'Make at least one meld first',
    falseClose: 'False close',
    handShown: 'hand shown to everyone',
    attachHelp: 'Select one card, then tap a meld on the table to attach it',
    meldTapHint: 'Select a card, then tap a meld. Double tap to zoom',
    meldZoomHint: 'Double tap to zoom',
    meldLocked: 'Closed for −10: no cards can be added here',
    meldZoomClose: 'Close',
    meldZoomLocked: 'Locked',
    meldZoomLabel: 'Meld cards',
    out: 'OUT',
    layoffTitle: 'Lay-off — show your melds',
    table: 'Table',
    yourCards: 'Your remaining cards',
    laySelected: 'Lay selected',
    ready: 'Ready — score my hand',
    waitingLayoff: 'Waiting for others to lay off…',
    pass: 'Not yet',
    doneRound: 'Done — one more round',
    roundsHint: 'Tap for points per round',
    roundsCol: 'Round',
    roundsTotal: 'Total',
    roundsEmpty: 'No rounds played yet',
    roundsClosed: 'closed',
    goTitle: 'Match over',
    playAgain: 'Play again',
    eliminated: 'Eliminated',
    leave: 'Leave',
    lobbyExit: 'Leave lobby',
    leaveMatch: 'Leave match',
    pauseSolo: 'Pause',
    resumeSolo: 'Resume',
    soloPausedTitle: 'Game paused',
    soloPausedNote: 'You can resume this solo game for 24 hours.',
    pauseToLobby: 'Back to lobby',
    pausedSoloBanner: 'Your solo game is paused.',
    hold: 'Hold',
    resume: 'Resume',
    // Lobby (global landing) strings — these were previously hardcoded English.
    rules: 'Rules',
    tagline: 'Gin Rummy\u2019s Spanish-deck cousin — play free in your browser against bots or with friends, no download needed.',
    howToPlayChinchon: 'How to play Chinchón',
    lobbyTitle: 'Lobby',
    generalChat: 'General chat',
    noMessagesYet: 'No messages yet',
    potmCrownTitle: 'The Golden Crown',
    potmTitle: 'Player of the Month',
    goldenCrownAria: 'The Golden Crown, Player of the Month',
    silverBadgeAria: '2nd place, Player of the Month',
    bronzeBadgeAria: '3rd place, Player of the Month',
    potmLaunch: 'First crown awarded the first week of February.',
    potmPrizeLine: '1st place wins {n} XP',
    potmXp: '{n} XP',
    potmGames: '{w} wins · {g} games',
    potmWinOne: 'win',
    potmWinMany: 'wins',
    potmGameOne: 'game',
    potmGameMany: 'games',
    potmThisMonth: 'This month',
    potmPhotoAdd: 'Add photo',
    potmPhotoChange: 'Change photo',
    potmCrowned: 'Last month: {name}',
    potmPrize: '+{n} XP',
    potmTiebreak: 'Tiebreak',
    potmTiebreakPending: 'Tiebreak pending',
    potmPickSlots: 'Choose exactly 2 of the 3 times',
    potmDeadline: 'Choose by {time}',
    potmSecond: '2nd',
    potmPlace1: '1st',
    potmPlace2: '2nd',
    potmPlace3: '3rd',
    potmAgreed: 'Tiebreak at {time}',
    potmCountdown: 'Starts in {time}',
    potmBanner: 'Your Tiebreak starts at {time}',
    potmSit: 'Sit and play',
    potmWatch: 'Watch',
    potmWatching: '{n} watching',
    potmPhotoHint: 'Add a photo next to your name on the board.',
    potmPhotoRemove: 'Remove photo',
    potmPhotoSaved: 'Photo saved.',
    potmPhotoRemoved: 'Photo removed.',
    potmPhotoFail: 'Could not save that photo.',
    comingSoon: 'Board',
    editBoard: 'Edit board',
    addSoon: 'Add',
    addNotice: 'Add notice',
    saveSoon: 'Save',
    clearSoon: 'Clear',
    editSoon: 'Edit',
    deleteSoon: 'Delete',
    closeSoon: 'Close',
    autoTranslate: 'Automatic translation',
    soonPlaceholder: 'Type in English or Spanish',
    soonFull: 'The board already has 3 notices.',
    soonEmpty: 'Type a notice first.',
    soonOffline: 'Automatic translation could not reach the service. Both lines kept the original text.',
    soonSaved: 'Saved.',
    saySomething: 'Say something…',
    backToLobby: '← Back to lobby',
    upTableTitle: 'The tables',
    upTablesIntro: 'Sit at a table. It deals by itself when it is full.',
    tableOfN: 'Table of {n}',
    tableAutoNote: 'Starts by itself at {n}',
    upTableMove: 'Move here',
    tableTapToSit: 'Tap to sit',
    tableYouIn: 'You are in',
    tableNoOne: 'Empty',
    tableStarting: 'Starting...',
    upTableJoin: 'Up for a game',
    upTableLeave: 'Leave the table',
    upTableEmpty: 'Tap to add your name',
    upTableNeedTwo: 'Waiting for at least one more player',
    upTableWaitHost: 'Waiting for the table to fill (or for the host to start)',
    upTableFull: 'That table is full',
    upTableInRoom: 'You are already in a room',
    upTableFail: 'Could not do that. Try again.',
    upTableYouHost: 'You are the host',
    deckLabel: 'Card deck',
    deckClassic: 'Doce',
    deckStained: 'Stained Glass',
    deckHispania: 'Hispania',
    deckAmericana: 'Americana',
    deckComingSoon: 'Coming soon',
    // Coins and shop (Dec 11, 2026). Coins are bought only; games give XP.
    buyForCoins: 'Buy for {n} coins',
    openShop: 'Open shop',
    getMoreCoins: 'Get more coins',
    shopBalanceLine: 'You have {n} coins',
    shopSummaryLine: 'Level {level} · You have {n} coins',
    guestWord: 'Guest',
    signUpLink: 'Sign up',
    guestHostLiveMsg: 'Sign up to host Live multiplayer tables',
    lobbyPlayerOpenShop: '{name}, {level}, {coins}, open shop',
    shopTabCoins: 'Coins',
    shopNeedMore: 'You need {n} more coins',
    shopHostDeck: 'Using it picks the deck for this table.',
    coinsBalance: '{n} coins',
    shopOpen: 'Shop',
    deckPreviewLabel: 'Preview: joker, 1, 7, king',
    coinsOpenShop: 'Coins: {n}, open shop',
    shopClose: 'Close shop',
    shopTitle: 'Coin shop',
    shopBack: 'Back',
    shopCoinFlip: 'Coin balance',
    haveACode: 'Have a code?',
    accountTitle: 'Account',
    accountName: 'Username',
    accountEmail: 'Email',
    accountMembership: 'Tier',
    accountNotProvided: 'Not provided',
    accountFree: 'Free account',
    accountMember: 'Premier Pass',
    accountAdmin: 'Admin',
    accountItems: 'Assets',
    accountNoItems: 'None yet',
    accountItemCount: '{n} items',
    accountItemCountOne: '1 item',
    accountEmailExists: 'An account with this email already exists.',
    accountRenews: 'Premier Pass',
    accountEnds: 'Premier Pass',
    accountGuestNote: 'You are playing as a guest. Sign in to keep XP, coins and a membership.',
    accountOpen: 'Open account',
    dobLabel: 'Date of birth',
    dobRequired: 'Enter your date of birth.',
    dobInvalid: 'Enter a valid date of birth.',
    dobUnderage: 'You must be at least 18 years old to create an account.',
    handleLabel: 'Handle',
    handlePlaceholder: '@yourhandle',
    handleHint: 'Letters, numbers and underscores. Leave blank to use your username.',
    handleSave: 'Save',
    handleSaved: 'Username saved.',
    handleChars: 'Use 3 to 20 letters, numbers or underscores.',
    handleShort: 'Use at least 3 letters, numbers or underscores.',
    handleLong: 'Use at most 20 letters, numbers or underscores.',
    handleReserved: 'That handle is reserved. Pick another.',
    handleTaken: 'That handle is already taken.',
    handleInvalid: 'That handle is not valid.',
    usernamePassRequired: 'Premier Pass is required to change your username.',
    usernameNextChange: 'Next username change available on {date}',
    usernameChangeWait: 'Next username change available on {date}',
    birthYearLabel: 'YOB',
    mentionPlayer: 'Mention a player',
    countryLabel: 'Location',
    countryNone: 'None',
    countrySaved: 'Country saved.',
    countryInvalid: 'Pick a country from the list.',
    shopPacks: 'Buy coins',
    shopPackLine: '{coins} coins · {price}',
    shopItems: 'Decks, card backs and tables',
    shopTabDecks: 'Decks',
    shopTabBacks: 'Card backs',
    shopTabTables: 'Tables',
    shopTabBundles: 'Bundles',
    shopTabLiveHost: 'Extras',
    soloBotsLabel: 'Bots',
    soloBotsMore: 'More bots in the lobby shop',
    deckFromLobbyShop: 'Change it in the lobby shop',
    shopMoreBotsNote: 'Advanced bots that learn with every game they play. You never know what they’ll do next. One-time unlock: play solo against 1 to 6 of them. Free: solo with Wanape.Bot.',
    shopGameModesNote: 'One-time unlock: Minus 10 and Chinchon. Classic stays free.',
    modesLockedShop: 'Unlock Extra Game Modes in the lobby shop',
    shopTabPass: 'Pass',
    passTitle: 'Premier Pass',
    passPriceLine: '{price} · Lifetime access',
    passGet: 'Get the pass',
    passActiveLifetime: 'Your Premier Pass is active. Lifetime access.',
    passActiveRenews: 'Your Premier Pass is active.',
    passActiveEnds: 'Your Premier Pass is active.',
    passEnded: 'Your pass has ended. Items you bought with coins are still yours.',
    passManage: 'Manage billing',
    passManageNote: 'Open the billing page for this account.',
    passSignIn: 'Sign in with email to get the pass.',
    passBuyOff: 'The pass is not on sale right now.',
    passIncluded: 'Included in your pass',
    shopUnlockNote: 'One-time unlock. Host private rooms of 5 to 7 players and sit at the 7, 6 and 5 seat tables. Free for everyone: rooms of 2 to 4 and the 2, 3 and 4 seat tables.',
    tableLockedNote: 'Needs "Host live tables of 5 to 7 players".',
    tableUnlock: 'Unlock in the shop (200 coins)',
    tableLockedMsg: 'This table needs "Host live tables of 5 to 7 players" (shop, Live Host, 200 coins). The 2, 3 and 4 seat tables are free.',
    shopTabsLabel: 'Shop sections',
    shopKind_deck: 'Deck',
    shopKind_back: 'Card back',
    shopKind_table: 'Table',
    shopKind_pack: 'Theme pack',
    shopFree: 'Free',
    shopOwned: 'Owned',
    shopUse: 'Use',
    shopInUse: 'In use',
    shopNotEnough: 'Not enough coins. Buy a coin pack first.',
    shopSignIn: 'Sign in with email to buy coins and items.',
    shopBuyOff: 'Coin packs are not on sale yet.',
    shopTestMode: 'Test mode: no real money is taken (card 4242 4242 4242 4242).',
    shopError: 'Something went wrong. Please try again.',
    shopHistory: 'Recent coin activity',
    shopRules: 'Coins are only available to buy here. They never expire and can\'t be cashed out or sent to other players. A coin pack can be refunded within 14 days only if none of its coins have been used. No partial refunds. Coins can\'t be transferred to another account.',
    shopSupportLabel: 'Need help?',
    shopSupportEmail: 'support@playchinchon.com',
    promoCode: 'Promo code',
    promoPlaceholder: 'Enter Code',
    promoApply: 'Apply',
    promoAdded: '+{n} coins added!',
    promoInvalid: 'Invalid promo code.',
    promoDisabled: 'This promo code is disabled.',
    promoAlready: 'You already redeemed this code.',
    promoNeedSignIn: 'Sign in to redeem a promo code.',
    shopHaveCode: 'Have a code?',
    shopCodePlaceholder: 'Enter code',
    shopCodeApply: 'Redeem',
    shopCodeOk: 'Full access unlocked. Every deck, back, table and extra is yours.',
    shopCodeInvalid: 'That code is not valid.',
    shopCodeUsed: 'That code has already been used.',
    shopCodeAlready: 'Your account already has full access.',
    shopCodeTooMany: 'Too many tries. Please wait a few minutes.',
    'shopType_bought': 'Bought',
    'shopType_spent': 'Spent',
    'shopType_refunded': 'Refunded',
    'shopType_adjust': 'Adjusted',
    'shopType_bonus': 'Welcome coins',
    shopType_promo: 'Promo code',
    welcomeCoinsNote: 'Includes {n} welcome coins (not for tournaments)',
    welcomeCoinNote: 'Includes 1 welcome coin (not for tournaments)',
    shopPackIncludes: 'Includes: {items}',
    shopDesc_dos_esquinas: 'Classic lined back with two corner marks.',
    shopDesc_horizonte: 'Dark blue back with a glow along the horizon.',
    shopDesc_negro: 'Black back with a grid of light marks.',
    shopDesc_rosa: 'Black back with a grid of pink marks.',
    shopDesc_blue: 'The original blue table felt.',
    shopDesc_green_felt: 'Green felt with a soft woven gradient.',
    shopDesc_rainbow_felt: 'Muted jewel-tone rainbow felt.',
    shopDesc_oro_felt: 'Oros Gold felt with a woven grain and a warm edge.',
    shopDesc_hispania: 'Spanish deck art. The 1 of Oros is the Spanish flag, and the table uses 20 rotating regional flag card backs.',
    shopDesc_americana: 'Vintage banknote art. The 1 of Oros is the Statue of Liberty with a copper penny wild badge.',
    passCompareTitle: 'What the pass includes',
    passCompareDecks: 'All digital decks',
    passCompareBacks: 'All card backs',
    passCompareFelts: 'All tables',
    passCompareModes: 'Extra Game Modes',
    passCompareExtras: 'Host live tables of 5 to 7 players',
    passCompareBots: 'The Unpredictable Family advanced bots',
    passCompareRedHot: 'Host The Red Table',
    passCompareUsername: 'Change your @username once every 365 days and keep your XP',
    landingPreviewLabel: 'A Spanish deck on the table',
    signUpToEarnXp: 'Sign up to earn XP',
    signInForXp: 'Sign up and get 200 free coins, then earn XP as you play',
    alreadyHaveAccount: 'Already have an account?',
    guestsNoXp: 'Guests can play without XP.',
    signedInAs: 'Signed in as',
    levelWord: 'Level',
    xpToNext: '{n} XP to level {l}',
    signOut: 'Sign out',
    signInTitle: 'Sign in',
    signUpTitle: 'Sign up',
    signupEmailPlaceholder: 'Email',
    yearOfBirthLabel: 'Year of birth',
    yearOfBirthPlaceholder: 'YYYY',
    completeSignUpBtn: 'Complete sign up',
    confirmEmailTitle: 'Check your inbox',
    confirmEmailHelp: 'Check your inbox and enter code in the box to confirm your email',
    enterBtn: 'Enter',
    didntReceiveCode: 'Didn\'t receive code',
    yearInvalid: 'Enter a 4-digit year of birth.',
    oauthGoogle: 'Continue with Google',
    oauthApple: 'Continue with Apple',
    oauthFacebook: 'Continue with Facebook',
    oauthOrEmail: 'or continue with email',
    oauthCancelled: 'Sign-in was cancelled. You can try again or use your email.',
    oauthNoEmail: 'That account did not share a verified email. Please sign in with your email instead.',
    oauthSuspended: 'This account is currently suspended.',
    oauthFailed: 'Could not complete sign-in. Please try again or use your email.',
    signInHelp: 'We email you a 6-digit code. A 4-digit PIN is optional.',
    emailPlaceholder: '@handle or you@example.com',
    sendCode: 'Send email code',
    sendEmailCode: 'Send email code',
    signInWithPin: 'Sign in with PIN',
    lostEmailAccess: 'Lost access to your email?',
    pinSignInHelp: 'Enter the 4-digit PIN for this account.',
    pinPlaceholder: '4-digit PIN',
    recoverTitle: 'Recover your account',
    recoverHelp: 'Enter your old email, 4-digit PIN, and a new email. We will send a 6-digit code to the new email.',
    oldEmailPlaceholder: 'Old email',
    newEmailPlaceholder: 'New email',
    recoverSendCode: 'Send code to new email',
    recoverConfirm: 'Confirm new email',
    recoveryPin: 'Recovery PIN',
    pinNotSet: 'Not set',
    pinIsSet: 'Set',
    setPin: 'Set PIN',
    changePin: 'Change',
    removePin: 'Remove',
    currentPinPlaceholder: 'Current PIN',
    confirmPinPlaceholder: 'Confirm PIN',
    pinInvalid: 'Enter a 4-digit PIN.',
    pinMismatch: 'The PINs do not match.',
    pinBad: 'Those details are not right.',
    pinCooldown: 'Too many PIN tries. Wait an hour, or sign in with an email code.',
    pinLocked: 'PIN sign-in is locked. Sign in with an email code to unlock it.',
    pinSaved: 'PIN saved.',
    pinRemoved: 'PIN removed.',
    pinNeedCurrent: 'Enter your current PIN.',
    recoverSameEmail: 'The new email must be different from the old email.',
    enterCodeTitle: 'Enter your code',
    codeSentTo: 'We sent a code to',
    codeExpires: 'It expires in 10 minutes.',
    signInBtn: 'Sign in',
    sendNewCode: 'Send a new code',
    pickNameTitle: 'Pick your username',
    pickNameHelp: 'This is the name everyone sees, and your @username for chat mentions. 3 to 20 letters, numbers and underscores.',
    continueBtn: 'Continue',
    editBtn: 'Edit',
    appearAs: 'You will appear as:',
    confirmNameTitle: 'Is this your name?',
    nameForever: 'This username stays with this email and your XP. You can change it later in Account.',
    confirmName: 'Yes, that\'s my name',
    changeIt: 'Change it',
    back: 'Back',
    authBadEmail: 'That @handle or email does not look right.',
    authUnknownHandle: 'No account found with that @handle.',
    authEmailExists: 'That email already exists — please sign in.',
    authUserExists: 'User exists — please select another one.',
    guestFindingTable: 'Finding a table...',
    guestPlayerFound: 'Player found — joining table...',
    authWait: 'Please wait a moment before asking for another code.',
    authMailFailed: 'We could not send the email. Try again in a minute.',
    authWrongCode: 'That code is not right. {n} tries left.',
    authExpired: 'That code has expired. Send a new one.',
    authNoCode: 'Ask for a new code.',
    authNameTaken: 'That name is taken. Pick another.',
    authNameShort: 'At least 3 characters.',
    authNameLong: 'At most 20 characters.',
    authNameChars: 'Use only letters, numbers and underscores.',
    nameIsBot: 'That name belongs to a bot. Pick another.',
    authNameReserved: 'That name is reserved. Pick another.',
    authError: 'Something went wrong. Try again.',
    nameRegistered: 'That name belongs to a signed-in player. Pick another, or sign in.',
    xpWin: '+{n} XP for the win',
    xpChinchon: '+{n} XP for Chinchon!',
    xpFinish: '+{n} XP for finishing',
    xpLevelUp: 'Level up! You are now level {l}.',
    xpNone: 'No XP this match',
    postMatchTitle: 'Match complete',
    postMatchGuestNote: 'Signed-in accounts earn XP and levels.',
    postMatchMaxLevel: 'Max level',
    backToLobbyCta: 'Back to Lobby',
    xpWinReason: 'for the win',
    xpFinishReason: 'for finishing',
    xpChinchonReason: 'for Chinchon!',
    // Additional UI strings missing from EN
    rulesTitle: 'How to play',
    backToCreate: '← Back to create',
    soloVsBots: 'Play solo',
    selectLay: 'Select at least 3 cards to lay down',
    startGameShort: 'Start game',
    startTutorialMatch: 'Start tutorial',
    matchStarting: 'Match starting…',
    startFailed: 'Could not start the match. Try again.',
    joinRoomShort: 'Join room',
    send: 'Send',
    matchStartsIn: 'Match starts in {s}s…',
    waitingForMatch: 'Waiting for the match to start…',
    createRoomError: 'Could not create the room. Try again.',
    // Reclaim-flow strings
    seatReconnectedMsg: 'Your seat was opened on another device.',
    // Crash rejoin (Nov 29, 2026)
    seatLive: 'That player is still at the table. You can take the seat back only once it has dropped.',
    awayTag: 'Away',
    standInTag: 'Away · bot',
    standInTitle: 'Away: a bot is playing for them until they are back',
    waitingStandIn: 'Waiting for {name}… a bot plays for them in {s}s',
    standInNow: 'Let a bot play now',
    waitLonger: 'Wait longer',
    playerBack: '{name} is back',
    playerStandIn: '{name} dropped. A bot is playing for them.',
    makeANewGame: 'Start a new game',
    shareCodeNote: 'Send this code to the other players so they can join.',
    playersJoined: 'Players joined:',
    joinCodePlaceholder: 'e.g. LUNA',
    roundOverTitle: 'Round over',
    nextRound: 'Next round',
    soundOn: 'Sound on (tap to mute)',
    soundOff: 'Sound off (tap to turn on)',
    ambienceOn: 'Background on (tap to turn off)',
    ambienceOff: 'Background off (tap to turn on)',
    'backName_dos-esquinas': 'Dos esquinas',
    backName_horizonte: 'Horizonte Glow',
    backName_negro: 'Negro',
    backName_rosa: 'Rosa',
        waitingNextRound: 'Waiting for the next round...',
    errNotYourTurn: 'It is not your turn.',
    errNotDrawPhase: 'You have already drawn. Discard a card.',
    errNotDiscardPhase: 'Draw a card first.',
    errNotHoldCard: 'That card is not in your hand.',
    errClosingDiscard: 'The closing discard cannot be in a combination.',
    errReadRule: 'Read the rule first.',
    errOver100: 'You cannot close keeping that card: it would take you over 100. Close with nothing left over.',
    // Live waiting room (Nov 29, 2026, Dannel). Spanish has no accents.
    shareRoom: 'Share room',
    copied: 'Copied',
    linkCopied: 'Room link copied',
    playerJoined: '{name} joined',
    readyUp: 'Ready',
    imReady: 'Ready ✓',
    readyCount: '{n} of {m} ready',
    allReadyStarting: 'Everyone is ready. Starting…',
    waitForPlayer: 'No one yet? A bot will join when the timer ends.',
    hostTag: 'Host',
    youTag: 'you',
    levelTag: 'Lv {n}',
    botCardRecord: '{g} games · {w} wins',
    botCardClose: 'Close',
    reactVamos: 'Vamos!',
    reactSuerte: 'Suerte',
    reactOle: 'Ole',
    reactSlow: 'One at a time',
    tipOfTheDay: 'Tip of the day',
    tipNext: 'Tap for another',
    tipGame: 'Game',
    tipLife: 'Life',
    roomSoundOn: 'Sound on (tap to mute)',
    roomSoundOff: 'Sound off (tap to unmute)',
  },
  es: {
    title: 'Juega al Chinchón Online',
    joinLobby: 'Entrar a la sala',
    goToLobby: 'Ir a la sala',
    playNowGuest: 'Jugar ahora como invitado',
    guestGuidedHand: 'Mano guiada',
    guestGuidedHint: 'Aprende jugando',
    guestRegularHand: 'Mano normal',
    guestRegularHint: 'Entra directo a jugar',
    gameOver: '¡gana!',
    yourTurn: 'Tu turno',
    waiting: 'Esperando a los demás…',
    deadwood: 'sobrante',
    stock: 'Mazo',
    discard: 'Descarte',
    yourHand: 'Tu mano',
    roomChat: 'Chat de sala',
    quickNote: 'Nota rápida para la mesa…',
    reshuffle: 'Mazo rebarajado',
    close: 'Cerrar',
    makeMeld: 'Bajar',
    notMeld: 'Esas cartas no forman jugada',
    discardClose: 'Descartar y cerrar',
    discardPlain: 'Descartar',
    closeThrowNo: 'Tirar esta no cierra',
    confirmMelds: 'Confirmar',
    cancel: 'Cancelar',
    pickOneDiscard: 'Selecciona la carta que vas a tirar',
    closeDiscardTag: 'Tirar',
    closingBadge: '🔒 Cerrando…',
    needMeld: 'Primero forma al menos una jugada',
    falseClose: 'Cierre falso',
    handShown: 'mano a la vista de todos',
    attachHelp: 'Para añadir: selecciona una carta y toca una jugada de la mesa',
    meldTapHint: 'Selecciona una carta y toca una jugada. Doble toque para ampliar',
    meldZoomHint: 'Doble toque para ampliar',
    meldLocked: 'Cierre de −10: aquí no se pueden añadir cartas',
    meldZoomClose: 'Cerrar',
    meldZoomLocked: 'Cerrada',
    meldZoomLabel: 'Cartas de la jugada',
    out: 'FUERA',
    layoffTitle: 'Descarte — muestra tus combinaciones',
    table: 'Mesa',
    yourCards: 'Tus cartas restantes',
    laySelected: 'Poner seleccionadas',
    ready: 'Listo — contadme',
    waitingLayoff: 'Esperando a los demás…',
    pass: 'Todavía no',
    doneRound: 'Hecho — otra vuelta',
    roundsHint: 'Toca para ver los puntos de cada ronda',
    roundsCol: 'Ronda',
    roundsTotal: 'Total',
    roundsEmpty: 'Todavía no se ha jugado ninguna ronda',
    roundsClosed: 'cerr\u00f3',
    goTitle: 'Partida terminada',
    playAgain: 'Jugar otra vez',
    eliminated: 'Eliminados',
    leaveMatch: 'Salir de la partida',
    pauseSolo: 'Pausar',
    resumeSolo: 'Reanudar',
    soloPausedTitle: 'Partida en pausa',
    soloPausedNote: 'Puedes reanudar esta partida en solitario durante 24 horas.',
    pauseToLobby: 'Volver al lobby',
    pausedSoloBanner: 'Tu partida en solitario esta en pausa.',
    hold: 'Pausar',
    resume: 'Reanudar',
    tagline: 'El primo del Gin Rummy con baraja española: juega gratis en el navegador contra bots o con amigos, sin descargar nada.',
    howToPlayChinchon: 'Como jugar al Chinchon',
    lobbyTitle: 'Sala',
    generalChat: 'Chat general',
    noMessagesYet: 'Sin mensajes todavia',
    potmCrownTitle: 'La Corona de Oro',
    potmTitle: 'Jugador del Mes',
    goldenCrownAria: 'La Corona de Oro, Jugador del Mes',
    silverBadgeAria: '2.º puesto, Jugador del Mes',
    bronzeBadgeAria: '3.er puesto, Jugador del Mes',
    potmLaunch: 'La primera corona se entrega la primera semana de febrero.',
    potmPrizeLine: 'El 1.º gana {n} XP',
    potmXp: '{n} XP',
    potmGames: '{w} victorias · {g} partidas',
    potmWinOne: 'victoria',
    potmWinMany: 'victorias',
    potmGameOne: 'partida',
    potmGameMany: 'partidas',
    potmThisMonth: 'Este mes',
    potmPhotoAdd: 'Añadir foto',
    potmPhotoChange: 'Cambiar foto',
    potmCrowned: 'Mes pasado: {name}',
    potmPrize: '+{n} XP',
    potmTiebreak: 'Desempate',
    potmTiebreakPending: 'Desempate pendiente',
    potmPickSlots: 'Elige exactamente 2 de las 3 horas',
    potmDeadline: 'Elige antes de {time}',
    potmSecond: '2.º',
    potmPlace1: '1.º',
    potmPlace2: '2.º',
    potmPlace3: '3.º',
    potmAgreed: 'Desempate a las {time}',
    potmCountdown: 'Empieza en {time}',
    potmBanner: 'Tu desempate empieza a las {time}',
    potmSit: 'Sentarse y jugar',
    potmWatch: 'Mirar',
    potmWatching: '{n} mirando',
    potmPhotoHint: 'Añade una foto junto a tu nombre en el tablero.',
    potmPhotoRemove: 'Quitar foto',
    potmPhotoSaved: 'Foto guardada.',
    potmPhotoRemoved: 'Foto quitada.',
    potmPhotoFail: 'No se pudo guardar esa foto.',
    comingSoon: 'Cartelera',
    editBoard: 'Editar tablero',
    addSoon: 'Añadir',
    addNotice: 'Añadir aviso',
    saveSoon: 'Guardar',
    clearSoon: 'Vaciar',
    editSoon: 'Editar',
    deleteSoon: 'Borrar',
    closeSoon: 'Cerrar',
    autoTranslate: 'Traducción automática',
    soonPlaceholder: 'Escribe en inglés o español',
    soonFull: 'El tablero ya tiene 3 avisos.',
    soonEmpty: 'Escribe un aviso primero.',
    soonOffline: 'La traducción automática no pudo conectar. Las dos líneas conservan el texto original.',
    soonSaved: 'Guardado.',
    saySomething: 'Escribe algo…',
    backToLobby: '← Volver al lobby',
    upTableTitle: 'Las mesas',
    upTablesIntro: 'Sientate en una mesa. Empieza sola cuando se llena.',
    tableOfN: 'Mesa de {n}',
    tableAutoNote: 'Empieza sola con {n}',
    upTableMove: 'Cambiar aqui',
    tableTapToSit: 'Toca para sentarte',
    tableYouIn: 'Estas dentro',
    tableNoOne: 'Vacia',
    tableStarting: 'Empezando...',
    upTableJoin: 'Me apunto',
    upTableLeave: 'Salir de la mesa',
    upTableEmpty: 'Toca para apuntarte',
    upTableNeedTwo: 'Esperando al menos a un jugador mas',
    upTableWaitHost: 'Esperando a que se llene la mesa (o a que el anfitrion empiece)',
    upTableFull: 'Esa mesa esta llena',
    upTableInRoom: 'Ya estas en una sala',
    upTableFail: 'No se pudo. Intenta de nuevo.',
    upTableYouHost: 'Eres el anfitrion',
    deckLabel: 'Baraja',
    deckClassic: 'Doce',
    deckStained: 'Vitral',
    deckHispania: 'Hispania',
    deckAmericana: 'Americana',
    deckComingSoon: 'Proximamente',
    buyForCoins: 'Comprar por {n} monedas',
    openShop: 'Abrir tienda',
    getMoreCoins: 'Conseguir mas monedas',
    shopBalanceLine: 'Tienes {n} monedas',
    shopSummaryLine: 'Nivel {level} · Tienes {n} monedas',
    guestWord: 'Invitado',
    signUpLink: 'Crear cuenta',
    guestHostLiveMsg: 'Crea una cuenta para organizar mesas multijugador en vivo',
    lobbyPlayerOpenShop: '{name}, {level}, {coins}, abrir tienda',
    shopTabCoins: 'Monedas',
    shopNeedMore: 'Te faltan {n} monedas',
    shopHostDeck: 'Al usarla eliges la baraja de esta mesa.',
    coinsBalance: '{n} monedas',
    shopOpen: 'Tienda',
    deckPreviewLabel: 'Vista previa: comodin, 1, 7, rey',
    coinsOpenShop: 'Monedas: {n}, abrir tienda',
    shopClose: 'Cerrar tienda',
    shopTitle: 'Tienda de monedas',
    shopBack: 'Volver',
    shopCoinFlip: 'Saldo de monedas',
    haveACode: '¿Tienes un código?',
    accountTitle: 'Cuenta',
    accountName: 'Nombre de usuario',
    accountEmail: 'Correo',
    accountMembership: 'Plan',
    accountNotProvided: 'No indicado',
    accountFree: 'Cuenta gratuita',
    accountMember: 'Pase Premier',
    accountAdmin: 'Administrador',
    accountItems: 'Artículos',
    accountNoItems: 'Ninguno aún',
    accountItemCount: '{n} artículos',
    accountItemCountOne: '1 artículo',
    accountEmailExists: 'Ya existe una cuenta con este correo.',
    accountRenews: 'Pase Premier',
    accountEnds: 'Pase Premier',
    accountGuestNote: 'Estas jugando como invitado. Entra para guardar XP, monedas y una membresia.',
    accountOpen: 'Abrir cuenta',
    dobLabel: 'Fecha de nacimiento',
    dobRequired: 'Escribe tu fecha de nacimiento.',
    dobInvalid: 'Escribe una fecha de nacimiento valida.',
    dobUnderage: 'Debes tener al menos 18 años para crear una cuenta.',
    handleLabel: 'Identificador',
    handlePlaceholder: '@tuidentificador',
    handleHint: 'Letras, numeros y guiones bajos. Dejalo en blanco para usar tu nombre.',
    handleSave: 'Guardar',
    handleSaved: 'Nombre de usuario guardado.',
    handleChars: 'Usa 3 a 20 letras, numeros o guiones bajos.',
    handleShort: 'Usa al menos 3 letras, numeros o guiones bajos.',
    handleLong: 'Usa como maximo 20 letras, numeros o guiones bajos.',
    handleReserved: 'Ese identificador esta reservado. Elige otro.',
    handleTaken: 'Ese identificador ya esta en uso.',
    handleInvalid: 'Ese identificador no es valido.',
    usernamePassRequired: 'Necesitas el Pase Premier para cambiar tu nombre de usuario.',
    usernameNextChange: 'El próximo cambio de nombre de usuario estará disponible el {date}',
    usernameChangeWait: 'El próximo cambio de nombre de usuario estará disponible el {date}',
    birthYearLabel: 'Año nac.',
    mentionPlayer: 'Mencionar a un jugador',
    countryLabel: 'Ubicación',
    countryNone: 'Ninguno',
    countrySaved: 'Pais guardado.',
    countryInvalid: 'Elige un pais de la lista.',
    shopPacks: 'Comprar monedas',
    shopPackLine: '{coins} monedas · {price}',
    shopItems: 'Barajas, reversos y mesas',
    shopTabDecks: 'Barajas',
    shopTabBacks: 'Reversos',
    shopTabTables: 'Mesas',
    shopTabBundles: 'Paquetes',
    shopTabLiveHost: 'Extras',
    soloBotsLabel: 'Bots',
    soloBotsMore: 'Mas bots en la tienda del lobby',
    deckFromLobbyShop: 'Cambialo en la tienda del lobby',
    shopMoreBotsNote: 'Bots avanzados que aprenden con cada partida. Nunca sabes que haran. Se desbloquea una vez: juega solo contra 1 a 6 de ellos. Gratis: solo con Wanape.Bot.',
    shopGameModesNote: 'Se desbloquea una vez: Menos 10 y Chinchon. Clasico sigue gratis.',
    modesLockedShop: 'Desbloquea Modos de Juego en la tienda del lobby',
    shopTabPass: 'Pase',
    passTitle: 'Pase Premier',
    passPriceLine: '{price} · Acceso de por vida',
    passGet: 'Obtener el pase',
    passActiveLifetime: 'Tu Pase Premier esta activo. Acceso de por vida.',
    passActiveRenews: 'Tu Pase Premier esta activo.',
    passActiveEnds: 'Tu Pase Premier esta activo.',
    passEnded: 'Tu pase termino. Los articulos que compraste con monedas siguen siendo tuyos.',
    passManage: 'Administrar pagos',
    passManageNote: 'Abre la pagina de pagos de esta cuenta.',
    passSignIn: 'Inicia sesion con tu correo para obtener el pase.',
    passBuyOff: 'El pase no esta a la venta ahora.',
    passIncluded: 'Incluido en tu pase',
    shopUnlockNote: 'Se desbloquea una vez. Organiza salas privadas de 5 a 7 jugadores y sientate en las mesas de 7, 6 y 5. Gratis para todos: salas de 2 a 4 y las mesas de 2, 3 y 4.',
    tableLockedNote: 'Necesita "Organiza mesas en vivo de 5 a 7 jugadores".',
    tableUnlock: 'Desbloquear en la tienda (200 monedas)',
    tableLockedMsg: 'Esta mesa necesita "Organiza mesas en vivo de 5 a 7 jugadores" (tienda, Anfitrion en vivo, 200 monedas). Las mesas de 2, 3 y 4 son gratis.',
    shopTabsLabel: 'Secciones de la tienda',
    shopKind_deck: 'Baraja',
    shopKind_back: 'Reverso',
    shopKind_table: 'Mesa',
    shopKind_pack: 'Pack tema',
    shopFree: 'Gratis',
    shopOwned: 'Tuyo',
    shopUse: 'Usar',
    shopInUse: 'En uso',
    shopNotEnough: 'No tienes monedas suficientes. Compra un paquete primero.',
    shopSignIn: 'Inicia sesion con tu correo para comprar monedas y articulos.',
    shopBuyOff: 'Los paquetes de monedas aun no estan a la venta.',
    shopTestMode: 'Modo de prueba: no se cobra dinero real (tarjeta 4242 4242 4242 4242).',
    shopError: 'Algo salio mal. Intentalo de nuevo.',
    shopHistory: 'Movimientos recientes',
    shopRules: 'Las monedas solo se pueden comprar aquí. No caducan y no se pueden canjear por efectivo ni enviar a otros jugadores. Un paquete de monedas se puede reembolsar dentro de 14 días solo si no se ha usado ninguna de sus monedas. No hay reembolsos parciales. Las monedas no se pueden transferir a otra cuenta.',
    shopSupportLabel: 'Ayuda:',
    shopSupportEmail: 'soporte@playchinchon.com',
    promoCode: 'Código promocional',
    promoPlaceholder: 'Escribe el código',
    promoApply: 'Canjear',
    promoAdded: '¡+{n} monedas añadidas!',
    promoInvalid: 'Código no válido.',
    promoDisabled: 'Este código está desactivado.',
    promoAlready: 'Ya canjeaste este código.',
    promoNeedSignIn: 'Inicia sesión para canjear un código promocional.',
    shopHaveCode: 'Tienes un codigo?',
    shopCodePlaceholder: 'Escribe tu codigo',
    shopCodeApply: 'Canjear',
    shopCodeOk: 'Acceso completo activado. Todas las barajas, reversos, mesas y extras son tuyos.',
    shopCodeInvalid: 'Ese codigo no es valido.',
    shopCodeUsed: 'Ese codigo ya se uso.',
    shopCodeAlready: 'Tu cuenta ya tiene acceso completo.',
    shopCodeTooMany: 'Demasiados intentos. Espera unos minutos.',
    'shopType_bought': 'Compra',
    'shopType_spent': 'Gasto',
    'shopType_refunded': 'Reembolso',
    'shopType_adjust': 'Ajuste',
    'shopType_bonus': 'Monedas de bienvenida',
    shopType_promo: 'Código promocional',
    welcomeCoinsNote: 'Incluye {n} monedas de bienvenida (no validas para torneos)',
    welcomeCoinNote: 'Incluye 1 moneda de bienvenida (no valida para torneos)',
    shopPackIncludes: 'Incluye: {items}',
    shopDesc_dos_esquinas: 'Reverso clásico de líneas y las dos marcas de las esquinas.',
    shopDesc_horizonte: 'Reverso azul oscuro con un resplandor en el horizonte.',
    shopDesc_negro: 'Reverso negro con marcas claras en cuadrícula.',
    shopDesc_rosa: 'Reverso negro con marcas rosas en cuadrícula.',
    shopDesc_blue: 'Paño azul de la mesa, el aspecto original.',
    shopDesc_green_felt: 'Paño verde con un degradado suave.',
    shopDesc_rainbow_felt: 'Paño arcoíris de tonos joya apagados.',
    shopDesc_oro_felt: 'Paño Oro con grano tejido y un borde cálido.',
    shopDesc_hispania: 'Arte de baraja española. El 1 de Oros es la bandera de España, y la mesa usa 20 reversos rotativos con banderas regionales españolas.',
    shopDesc_americana: 'Arte estilo billete clasico. El 1 de Oros es la Estatua de la Libertad con insignia de centavo de cobre.',
    passCompareTitle: 'Qué incluye el pase',
    passCompareDecks: 'Todas las barajas digitales',
    passCompareBacks: 'Todos los reversos',
    passCompareFelts: 'Todas las mesas',
    passCompareModes: 'Modos de juego extra',
    passCompareExtras: 'Organiza mesas en vivo de 5 a 7 jugadores',
    passCompareBots: 'Bots avanzados de La Familia Impredecible',
    passCompareRedHot: 'Organiza La Mesa Roja',
    passCompareUsername: 'Cambia tu @usuario una vez cada 365 días y conserva tu XP',
    landingPreviewLabel: 'Una baraja española en la mesa',
    signUpToEarnXp: 'Registrate para ganar XP',
    signInForXp: 'Entra y recibe 200 monedas gratis, y gana XP al jugar',
    alreadyHaveAccount: 'Ya tienes cuenta?',
    guestsNoXp: 'Los invitados pueden jugar sin XP.',
    signedInAs: 'Conectado como',
    levelWord: 'Nivel',
    xpToNext: 'Faltan {n} XP para el nivel {l}',
    signOut: 'Cerrar sesion',
    signInTitle: 'Entrar',
    signUpTitle: 'Crear cuenta',
    signupEmailPlaceholder: 'Correo',
    yearOfBirthLabel: 'Año de nacimiento',
    yearOfBirthPlaceholder: 'AAAA',
    completeSignUpBtn: 'Completar registro',
    confirmEmailTitle: 'Revisa tu correo',
    confirmEmailHelp: 'Revisa tu correo y escribe el codigo en la casilla para confirmar tu correo',
    enterBtn: 'Entrar',
    didntReceiveCode: 'No recibi el codigo',
    yearInvalid: 'Escribe un año de nacimiento de 4 cifras.',
    oauthGoogle: 'Continuar con Google',
    oauthApple: 'Continuar con Apple',
    oauthFacebook: 'Continuar con Facebook',
    oauthOrEmail: 'o continua con tu correo',
    oauthCancelled: 'Se cancelo el inicio de sesion. Puedes intentarlo de nuevo o usar tu correo.',
    oauthNoEmail: 'Esa cuenta no compartio un correo verificado. Entra mejor con tu correo.',
    oauthSuspended: 'Esta cuenta esta suspendida en este momento.',
    oauthFailed: 'No se pudo completar el inicio de sesion. Intentalo de nuevo o usa tu correo.',
    signInHelp: 'Te enviamos un codigo de 6 cifras por correo. El PIN de 4 cifras es opcional.',
    emailPlaceholder: '@usuario o tu@correo.com',
    sendCode: 'Enviar código por correo',
    sendEmailCode: 'Enviar código por correo',
    signInWithPin: 'Entrar con PIN',
    lostEmailAccess: '¿Perdiste acceso a tu correo?',
    pinSignInHelp: 'Escribe el PIN de 4 cifras de esta cuenta.',
    pinPlaceholder: 'PIN de 4 cifras',
    recoverTitle: 'Recupera tu cuenta',
    recoverHelp: 'Escribe tu correo anterior, el PIN de 4 cifras y un correo nuevo. Enviaremos un código de 6 cifras al correo nuevo.',
    oldEmailPlaceholder: 'Correo anterior',
    newEmailPlaceholder: 'Correo nuevo',
    recoverSendCode: 'Enviar código al correo nuevo',
    recoverConfirm: 'Confirmar correo nuevo',
    recoveryPin: 'PIN de recuperación',
    pinNotSet: 'No configurado',
    pinIsSet: 'Configurado',
    setPin: 'Crear PIN',
    changePin: 'Cambiar',
    removePin: 'Quitar',
    currentPinPlaceholder: 'PIN actual',
    confirmPinPlaceholder: 'Confirmar PIN',
    pinInvalid: 'Escribe un PIN de 4 cifras.',
    pinMismatch: 'Los PIN no coinciden.',
    pinBad: 'Esos datos no son correctos.',
    pinCooldown: 'Demasiados intentos de PIN. Espera una hora o entra con un código por correo.',
    pinLocked: 'El PIN está bloqueado. Entra con un código por correo para desbloquearlo.',
    pinSaved: 'PIN guardado.',
    pinRemoved: 'PIN quitado.',
    pinNeedCurrent: 'Escribe tu PIN actual.',
    recoverSameEmail: 'El correo nuevo debe ser distinto del anterior.',
    enterCodeTitle: 'Escribe tu codigo',
    codeSentTo: 'Enviamos un codigo a',
    codeExpires: 'Caduca en 10 minutos.',
    signInBtn: 'Entrar',
    sendNewCode: 'Enviar otro codigo',
    pickNameTitle: 'Elige tu nombre de usuario',
    pickNameHelp: 'Es el nombre que todos ven, y tu @usuario para menciones. 3 a 20 letras, numeros y guiones bajos.',
    continueBtn: 'Continuar',
    editBtn: 'Editar',
    appearAs: 'Apareceras como:',
    confirmNameTitle: 'Es este tu nombre?',
    nameForever: 'Este nombre de usuario queda unido a este correo y a tu XP. Puedes cambiarlo luego en Cuenta.',
    confirmName: 'Si, ese es mi nombre',
    changeIt: 'Cambiarlo',
    back: 'Volver',
    authBadEmail: 'Ese @usuario o correo no parece correcto.',
    authUnknownHandle: 'No hay ninguna cuenta con ese @usuario.',
    authEmailExists: 'Ese correo ya existe — por favor inicia sesion.',
    authUserExists: 'Ese usuario ya existe — por favor elige otro.',
    guestFindingTable: 'Buscando mesa...',
    guestPlayerFound: 'Jugador encontrado — entrando a la mesa...',
    authWait: 'Espera un momento antes de pedir otro codigo.',
    authMailFailed: 'No pudimos enviar el correo. Intentalo en un minuto.',
    authWrongCode: 'Ese codigo no es correcto. Quedan {n} intentos.',
    authExpired: 'Ese codigo ha caducado. Pide otro.',
    authNoCode: 'Pide un codigo nuevo.',
    authNameTaken: 'Ese nombre ya esta cogido. Elige otro.',
    authNameShort: 'Minimo 3 caracteres.',
    authNameLong: 'Maximo 20 caracteres.',
    authNameChars: 'Usa solo letras, numeros y guiones bajos.',
    nameIsBot: 'Ese nombre es de un bot. Elige otro.',
    authNameReserved: 'Ese nombre esta reservado. Elige otro.',
    authError: 'Algo salio mal. Intentalo otra vez.',
    nameRegistered: 'Ese nombre es de un jugador con cuenta. Elige otro o inicia sesion.',
    xpWin: '+{n} XP por ganar',
    xpChinchon: '+{n} XP por Chinchon!',
    xpFinish: '+{n} XP por terminar',
    xpLevelUp: 'Subes de nivel! Ahora eres nivel {l}.',
    xpNone: 'Sin XP en esta partida',
    postMatchTitle: 'Partida completa',
    postMatchGuestNote: 'Las cuentas con sesion iniciada ganan XP y niveles.',
    postMatchMaxLevel: 'Nivel maximo',
    backToLobbyCta: 'Volver al lobby',
    xpWinReason: 'por ganar',
    xpFinishReason: 'por terminar',
    xpChinchonReason: 'por Chinchon!',
    rules: 'Reglas',
    leave: 'Salir',
    lobbyExit: 'Salir del lobby',
    // Additional UI strings missing from ES
    rulesTitle: 'Como jugar',
    backToCreate: '← Volver a crear',
    yourName: '@usuario o correo',
    createRoom: 'Crear sala',
    gameModeLabel: 'Modo de juego',
    modeClassic: 'Clasico',
    modeMinus10: 'Menos 10',
    modeChinchon: 'Chinchon',
    modeOneKillerRound: 'Ronda Mortal',
    killerModeHint: '1 ronda. Solo cierra un Chinchon de 7 cartas. Quien gana se lleva 250 XP; el resto 0.',
    modeSmokingBreak: 'Pausa de Cigarro',
    modePoker: 'Chin-Poquer',
    modeExplainPoker: 'Carrera de 5 manos con ticket: 1.000 fichas, ante 50, apuestas de apertura, una subida a mitad de mano, el sobrante mas bajo gana el bote. 3 tickets gratis al dia.',
    pokerTicketsLeft: '{n}/3 tickets gratis hoy',
    pokerGuestPrompt: 'Crea una cuenta gratis para jugar Chin-Poquer con tickets y fichas gratis.',
    pokerNoTickets: 'Se acabaron los tickets gratis de hoy — se recargan manana.',
    pokerPot: 'Bote {n}',
    pokerCheck: 'Pasar',
    pokerCall: 'Igualar',
    pokerRaise50: '+50',
    pokerRaise100: '+100',
    pokerAllIn: 'All-In',
    pokerFold: 'Retirarse',
    pokerRaise: 'Subir',
    pokerFolded: 'Retirado',
    pokerAllInPill: 'All-In',
    pokerKnockout: '¡KNOCKOUT!',
    pokerRunSummary: 'Resumen Chin-Poquer',
    pokerPlayAnother: 'Jugar otra carrera',
    pokerWeeklyBoard: 'Clasificacion semanal Chin-Poquer',
    pokerCareerKo: 'Knockouts de carrera',
    pokerHandKo: 'Knockouts de esta carrera',
    pokerFinalStack: 'Fichas finales',
    pokerNewBest: 'Nuevo record personal',
    pokerNewWeekBest: 'Nuevo record semanal',
    pokerClassicDeck: 'Baraja: Clasica',
    pokerClassicDeckNote: 'Chin-Poquer usa la baraja Clasica por ahora.',
    pokerHandSize: 'Tamaño de mano',
    pokerHand5: '5 cartas',
    pokerHand7: '7 cartas',
    pokerBadge5: 'Chin-Poquer · 5 cartas',
    pokerBadge7: 'Chin-Poquer · 7 cartas',
    pokerShowdown: 'Showdown',
    modeExplainClassic: 'Reglas familiares estandar: cierra con sobrante ≤ 5, cierre limpio −10, el Chinchon gana la partida, fuera a 101.',
    modeExplainMinus10: 'Solo cierres limpios −10, fuera a 51, llega a −50 para ganar; un cierre malo muestra tu mano.',
    modeExplainChinchon: 'Solo cierres de Chinchon de 7 cartas (suma 0, sin pegar cartas), fuera a 76; un cierre malo muestra tu mano.',
    modeExplainOneKillerRound: '1 ronda. Solo cierra un Chinchon de 7 cartas. Quien gana se lleva 250 XP; el resto 0. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitacion o Partida rapida.',
    modeExplainSmokingBreak: 'Reglas clásicas con reloj de 17 segundos por turno que empieza en tu turno, fuera a 51 — turnos de ritmo rápido.',
    smokingBreakBanner: 'Pausa de Cigarro · Fuera a 51 · 17s',
    feltRulesSmokingBreak: 'PAUSA DE CIGARRO · Reglas clásicas · Fuera a 51 · 17s',
    feltRulesMinus10: 'MENOS 10 · Solo cierra -10 · Pega en juegos (no en -10) · Gana -50 · Sale +51 · Cierre falso muestra cartas',
    feltRulesChinchon: 'CHINCHON · Solo cierra Chinchon (0 pts) · Sin pegar cartas · Sale +76 · Cierre falso muestra cartas',
    feltRulesKiller: 'RONDA MORTAL · Solo cierra Chinchon · 1 ronda · Quien gana se lleva 250 XP',
    xpToWin: '{n} XP por ganar',
    xpToWinKiller: '250 XP para ganar',
    falseCloseToast: '{name}: cierre falso',
    tiebreakRound: 'Ronda de desempate',
    createRoomBtn: 'Multijugador',
    quickPlay: 'Partida rápida',
    quickPlaySub: 'Juega ya con quien sea',
    createRoomSub: 'Crea una sala para amigos',
    soloSub: 'Juega contra bots',
    joinCodeSub: 'Usa el codigo de un amigo',
    quickPlayOpen: '{n} asientos libres con anfitrión',
    quickPlayEmpty: 'No hay mesas abiertas con anfitrión ahora mismo — juega solo, crea tu propia mesa o inténtalo de nuevo en un momento.',
    quickPlayFail: 'No se pudo entrar a una mesa. Inténtalo de nuevo.',
    shuffledPlay: 'Partida aleatoria',
    redTableBtn: 'La Mesa Roja',
    shuffledPlayLocked: 'Solo para miembros del Pase Premier',
    shuffledPlayFailed: 'No se pudo abrir La Mesa Roja. Intentalo de nuevo.',
    shuffledPlayExplain: 'Mesa al rojo vivo (Pase Premier): modo, baraja, dorso, asientos (jugadores reales + bots), eliminación (45–126) y 500–1,500 XP al azar. El anfitrión puede barajar de nuevo 1 vez gratis en la sala de espera. Si el anfitrión se va, la mesa se cierra y los demás vuelven al lobby sin perder XP. Ojo: -250 XP si abandonas a mitad de partida. Solo con Pase Premier.',
    shuffledReshuffle: 'Barajar de nuevo (1 gratis)',
    shuffledHostLeft: 'El anfitrión dejó la mesa al rojo vivo. Volviste al lobby sin perder XP.',
    shuffledPlayInfo: 'Sobre La Mesa Roja',
    shuffledPlayWait: 'Esperando al menos 1 jugador real más...',
    shuffledStartFill: 'Empezar y completar con bots',
    shuffledPlayRoll: 'Salió {mode} · {deck} · {table} · Sale {score}',
    passBadge: 'Premier',
    shuffledOutAt: 'Sale {n}',
    shuffledAbandonWarn: 'Abandonar una Partida aleatoria en curso cuesta 250 XP.',
    shuffledAbandonNote: 'Abandonar una partida en curso cuesta 250 XP.',
    shuffledFeltTitle: 'Al rojo vivo',
    shuffledFeltLive: '{h} reales · {b} bots',
    shuffledFeltOut: 'Eliminación: {n}',
    shuffledFeltAbandon: '-250 XP si abandonas',
    shuffledFeltModeClassic: 'Clásico',
    shuffledFeltModeMinus10: 'Menos 10',
    shuffledFeltModeChinchon: 'Chinchón',
    redHot: 'Al rojo vivo',
    shuffledDiffEasy: 'Fácil',
    shuffledDiffNormal: 'Normal',
    shuffledDiffHard: 'Difícil',
    shuffleRevealDeck: 'Baraja',
    shuffleRevealBack: 'Dorso',
    shuffleRevealBots: 'Bots',
    shuffleRevealLive: 'Jugadores reales',
    shuffleRevealOut: 'Puntos para salir',
    shuffleRevealXp: 'XP al ganar',
    shuffleRevealLiveN: '{n} reales',
    shuffleRevealBotsN: '{n} bots · {diff}',
    roomCode: 'Codigo de sala:',
    copy: 'Copiar',
    playersJoined: 'Jugadores unidos:',
    roomNameLabel: 'Sala:',
    voiceLinkLabel: 'Enlace de llamada (opcional)',
    voiceLinkSave: 'Guardar',
    voiceLinkSaved: 'Llamada de voz',
    voiceLinkNone: 'Aun no hay enlace de llamada.',
    joinVoiceCall: 'Unirse a la llamada',
    joinCall: 'Unirse',
    addCallLink: 'Agregar enlace',
    changeCallLink: 'Cambiar enlace',
    idleRemoved: 'Estuviste inactivo en el lobby 30 minutos y saliste. Escribe tu nombre para volver.',
    joinRoom: 'Unirse a sala',
    waitingRoomCode: 'Unirse con código',
    player: 'Jugador',
    soloVsBots: 'Jugar solo',
    selectLay: 'Selecciona ≥3 cartas para poner',
    startGameShort: 'Empezar partida',
    startTutorialMatch: 'Empezar tutorial',
    matchStarting: 'Partida comenzando…',
    startFailed: 'No se pudo empezar la partida. Inténtalo de nuevo.',
    joinRoomShort: 'Unirse a sala',
    send: 'Enviar',
    matchStartsIn: 'La partida empieza en {s}s…',
    waitingForMatch: 'Esperando a que empiece la partida…',
    createRoomError: 'No se pudo crear la sala. Inténtalo de nuevo.',
    // Reclaim-flow strings
    seatReconnectedMsg: 'Este asiento se reconecto desde otro dispositivo.',
    // Crash rejoin (Nov 29, 2026)
    seatLive: 'Ese jugador sigue en la mesa. Solo puedes recuperar el asiento cuando se haya desconectado.',
    awayTag: 'Ausente',
    standInTag: 'Ausente · bot',
    standInTitle: 'Ausente: un bot juega por el hasta que vuelva',
    waitingStandIn: 'Esperando a {name}… un bot juega por el en {s}s',
    standInNow: 'Que juegue un bot ya',
    waitLonger: 'Esperar mas',
    playerBack: '{name} ha vuelto',
    playerStandIn: '{name} se desconecto. Un bot juega en su lugar.',
    makeANewGame: 'Crear una partida nueva',
    roundOverTitle: 'Fin de la ronda',
    nextRound: 'Siguiente ronda',
    soundOn: 'Sonido activado (toca para silenciar)',
    soundOff: 'Sonido desactivado (toca para activarlo)',
    ambienceOn: 'Ambiente activado (toca para quitarlo)',
    ambienceOff: 'Ambiente desactivado (toca para activarlo)',
    'backName_dos-esquinas': 'Dos esquinas',
    backName_horizonte: 'Horizonte Glow',
    backName_negro: 'Negro',
    backName_rosa: 'Rosa',
        waitingNextRound: 'Esperando la siguiente ronda...',
    errNotYourTurn: 'No es tu turno.',
    errNotDrawPhase: 'Ya has robado. Descarta una carta.',
    errNotDiscardPhase: 'Primero roba una carta.',
    errNotHoldCard: 'Esa carta no esta en tu mano.',
    errClosingDiscard: 'El descarte de cierre no puede ir en una combinacion.',
    errReadRule: 'Lee la regla primero.',
    errOver100: 'No puedes cerrar con esa carta: pasarias de 100. Cierra sin carta suelta.',
    // Live waiting room (Nov 29, 2026, Dannel). Spanish has no accents.
    shareRoom: 'Compartir sala',
    copied: 'Copiado',
    linkCopied: 'Enlace de la sala copiado',
    playerJoined: '{name} se unio',
    readyUp: 'Listo',
    imReady: 'Listo ✓',
    readyCount: '{n} de {m} listos',
    allReadyStarting: 'Todos listos. Empezamos…',
    waitForPlayer: '¿Nadie todavía? Un bot se unirá cuando acabe el tiempo.',
    hostTag: 'Anfitrion',
    youTag: 'tu',
    levelTag: 'Nv {n}',
    botCardRecord: '{g} partidas · {w} victorias',
    botCardClose: 'Cerrar',
    reactVamos: 'Vamos!',
    reactSuerte: 'Suerte',
    reactOle: 'Ole',
    reactSlow: 'De una en una',
    tipOfTheDay: 'Consejo del dia',
    tipNext: 'Toca para otro',
    tipGame: 'Juego',
    tipLife: 'Vida',
    roomSoundOn: 'Sonido activado (toca para silenciar)',
    roomSoundOff: 'Sonido apagado (toca para activar)',
    // Waiting screen strings that were still English in Spanish (Nov 29, 2026, Dannel).
    copyLink: 'Copiar enlace',
    share: 'Compartir',
    shareCodeNote: 'Envia este codigo a los demas jugadores para que se unan.',
  },
};

// Rules text shown in the lobby "Gameplay" screen. Grouped by game mode so
// Classic, Minus 10, and Chinchon each sit in their own card. Inner order for
// Classic stays the approved reading order (win -> deck -> hand -> runs ->
// sets -> closing -> scoring -> out/match).
const RULES_EN = [
  {
    mode: 'Classic Mode',
    sections: [
      { title: 'How to win', body: 'You win a Classic match by closing with a Chinchon — all 7 cards in one single meld — which wins the entire match outright, or by being the last player remaining under 101 points. If every remaining player crosses 101 on the same hand, the lowest total score wins.' },
      { title: 'The deck', body: 'We play with 80 cards: two Spanish decks of 40. Each suit — Oros (coins), Copas (cups), Espadas (swords), Bastos (clubs) — has ranks 1 through 7, plus 10, 11, and 12. The 1 of Oros is wild: it can stand in for any card in a meld (only one wild per meld), but it can also be used as a natural 1.' },
      { title: 'Your hand', body: 'You will always hold seven cards. On your turn, draw one card from the stock or the discard pile, then discard one — so you always have seven cards in your hand.' },
      { title: 'Runs', body: 'A run is three or more cards of the same suit, in order. Because the deck skips 8 and 9, the sequence flows right from 7 to 10 — so 6-7-10 is a valid run, and 11-12-1 is also a valid run. The wild 1 of Oros can fill in anywhere a card is needed. Two limits: it cannot be used as a second wild in a chinchon win — but if two 1s of Oros are in a trio, one must be the actual 1 of Oros. Otherwise it can be any card, anywhere.' },
      { title: 'Sets', body: 'A set is three or more cards of the same rank, any suits — like three 10s.' },
      { title: 'Closing', body: 'When your 7 cards are melds with a small leftover, you can close. A clean close is a 4-card meld plus a 3-card meld with nothing left — that scores −10. You can also close with two 3-card melds and one leftover card worth 5 or less. After a close that is not a Chinchon, the other active players lay down their melds and can lay off leftover cards onto table melds. A 2-player hand has 1 lay-off pass; 3 or more active players have 2 passes.' },
      { title: 'Scoring', body: 'The computer keeps the score — you never do. After everyone reveals their hands, the computer counts each player\'s leftover cards. Face cards 10, 11, 12 count as 10 each; the 1 of Oros counts as 0 (it\'s wild); other cards count their number. A clean close by the closer scores −10. The floor is −50 — but you don\'t win automatically at −50; it just means you\'re the farthest from the 101-out line.' },
      { title: 'Out and match', body: 'Players who reach 101 or more points are out. More than one player can be eliminated in the same round. The last player remaining under 101 wins, unless someone hits Chinchon first. If every remaining player crosses 101 on the same hand, the lowest total score wins. 2 to 7 players.' },
    ],
  },
  {
    mode: 'Minus 10 Mode',
    sections: [
      { title: 'Closing', body: 'Minus 10 uses the same deck, deal, runs, and sets as Classic. You can only close with a clean hand — all 7 cards melded and 0 leftover cards. You cannot close with a leftover card of 5 or less.' },
      { title: 'Scoring', body: 'Every legal close scores −10, including a 7-card Chinchon, so a Chinchon does not win the match on the spot. Leftover cards still count as in Classic. Standard two-round lay-offs stay on, and the closer\'s melds stay locked, just like a −10 close in Classic.' },
      { title: 'Out and match', body: 'Players are out at 51 points or more. Reaching −50 points or lower wins the match immediately. The Close button is always available on your discard turn; a false close leaves your hand face up until the round ends. 2 to 7 players.' },
    ],
  },
  {
    mode: 'Chinchon Mode',
    sections: [
      { title: 'Closing', body: 'Chinchon mode uses the same deck, deal, runs, and sets as Classic. You can only close with a 7-card Chinchon — either a 7-card continuous run of the same suit or 7 cards of the same number. You cannot close with 4+3, 3+3, or a leftover card.' },
      { title: 'Scoring', body: 'Closing with a Chinchon scores 0 points and play continues; it does not win the match on the spot. There are no lay-offs onto other players\' melds. After someone closes, each remaining player gets one turn to lay down their own melds and count their leftover cards.' },
      { title: 'Out and match', body: 'Players are out at 76 points or more. If the last two active players are both eliminated on the same round with the same total, they play one sudden-death round to decide the winner. The Close button is always available on your discard turn; a false close leaves your hand face up until the round ends. 2 to 7 players.' },
    ],
  },
  {
    id: 'oneKillerRound',
    mode: 'One Killer Round',
    sections: [
      { title: 'Rules', body: '1 round. Only a 7-card Chinchón closes. Winner takes 250 XP; everyone else gets 0. Premier Pass to host; anyone can join by invite or Quick Play.' },
    ],
  },
  {
    id: 'smokingBreak',
    mode: 'Smoking Break Mode',
    sections: [
      { title: 'Rules', body: 'Smoking Break uses Classic rules with a 17-second turn clock that starts when it is your turn (auto-plays on timeout), out at 51 — fast-paced turns. Premier Pass to host; anyone can join by invite or Quick Play.' },
    ],
  },
  {
    id: 'poker',
    mode: 'Chin-Poquer',
    sections: [
      { title: 'Rules', body: 'Chin-Poquer is a 5-hand ticket run. Every player starts with 1,000 play chips (never Coins). Each hand antes 50, then an opening bet, then normal Chinchón turns with one mid-hand raise. A legal close is a showdown: lowest leftover wins the pot; a 7-card Chinchón beats any other close. Runs may wrap 12 to 1, and the wild 1 of Oros scores 0. Free for signed-up accounts: 3 tickets a day.' },
    ],
  },
];

// Spanish mirror of the locked EN rules (same order, no numbers, bold titles).
const RULES_ES = [
  {
    mode: 'Modo Clasico:',
    sections: [
      { title: 'Como ganar:', body: 'Ganas una partida Clasica cerrando con un Chinchon — las 7 cartas en una sola combinacion — que gana la partida entera, o siendo el ultimo jugador que sigue por debajo de 101 puntos. Si todos los jugadores que quedan cruzan 101 en la misma mano, gana el puntaje total mas bajo.' },
      { title: 'La baraja:', body: 'Jugamos con 80 cartas: dos barajas españolas de 40. Cada palo — Oros, Copas, Espadas, Bastos o equivalentes  — tiene los numeros del 1 al 7, mas el 10, el 11 y el 12. El 1 de Oros es comodin: puede ocupar el lugar de cualquier carta en un mele (solo un comodin por mele), pero tambien puede usarse como un 1 natural.' },
      { title: 'Tu mano:', body: 'Siempre tendras siete cartas. En tu turno, robas una carta del mazo o de la pila de descarte, y luego debes descartar una — asi siempre tienes siete cartas en la mano.' },
      { title: 'Escaleras:', body: 'Una escalera es tres o mas cartas del mismo palo, en orden. Como la baraja salta el 8 y el 9, la secuencia pasa del 7 al 10 — asi que 6-7-10 es una escalera valida, y tambien lo es 11-12-1. El comodin 1 de Oros puede llenar cualquier hueco. Dos limites: no puede usarse como segundo comodin en un chinchon — pero si hay dos 1 de Oros en un trio, uno debe ser el 1 de Oros real. Fuera de eso, puede ser cualquiera, en cualquier lugar.' },
      { title: 'Grupos:', body: 'Un grupo es tres o mas cartas del mismo numero, de cualquier palo — como tres 10.' },
      { title: 'Cerrar:', body: 'Cuando tus 7 cartas forman meles con un pequeño sobrante, puedes cerrar. Un cierre limpio es un mele de 4 mas un mele de 3 sin nada de sobrante — eso suma −10. O dos meles de 3 con una carta sobrante que valga 5 o menos. Tras un cierre que no es Chinchon, los demas jugadores activos bajan sus meles y pueden pegar cartas sobrantes. Con 2 jugadores activos hay 1 ronda para pegar; con 3 o mas hay 2.' },
      { title: 'Puntaje:', body: 'La computadora lleva el puntaje — tu nunca. Cuando todos muestran sus manos, la computadora cuenta las cartas sobrantes de cada jugador. Las figuras 10, 11, 12 valen 10 cada una; el 1 de Oros vale 0 (es comodin); las demas cartas valen su numero. Un cierre limpio del que cierra suma −10. El piso es −50 — pero no ganas automaticamente con −50; solo significa que estas mas lejos de la linea de salida en 101.' },
      { title: 'Salida y partida:', body: 'Los jugadores que llegan a 101 puntos o mas quedan fuera. Mas de un jugador puede quedar fuera en la misma ronda. Gana el ultimo jugador que sigue por debajo de 101, salvo que alguien haga Chinchon antes. Si todos los que quedan cruzan 101 en la misma mano, gana el puntaje total mas bajo. De 2 a 7 jugadores.' },
    ],
  },
  {
    mode: 'Modo Menos 10:',
    sections: [
      { title: 'Cerrar:', body: 'Menos 10 usa la misma baraja, el mismo reparto, las mismas escaleras y los mismos grupos que Clasico. Solo puedes cerrar con la mano limpia — las 7 cartas en meles y 0 cartas sobrantes. No puedes cerrar con una carta sobrante de 5 o menos.' },
      { title: 'Puntaje:', body: 'Cada cierre legal suma −10, incluido un Chinchon de 7 cartas, asi que un Chinchon no gana la partida en el acto. Las cartas sobrantes siguen valiendo como en Clasico. Siguen las dos rondas normales para pegar cartas, y los meles de quien cierra quedan bloqueados, igual que en un cierre de −10 en Clasico.' },
      { title: 'Salida y partida:', body: 'Quedas fuera con 51 puntos o mas. Llegar a −50 puntos o menos gana la partida al momento. El boton Cerrar esta siempre disponible en tu turno de descarte; un cierre falso deja tu mano boca arriba hasta que termina la ronda. De 2 a 7 jugadores.' },
    ],
  },
  {
    mode: 'Modo Chinchon:',
    sections: [
      { title: 'Cerrar:', body: 'El modo Chinchon usa la misma baraja, el mismo reparto, las mismas escaleras y los mismos grupos que Clasico. Solo puedes cerrar con un Chinchon de 7 cartas — una escalera continua de 7 cartas del mismo palo, o 7 cartas del mismo numero. No valen los cierres de 4+3, de 3+3 ni con carta sobrante.' },
      { title: 'Puntaje:', body: 'Cerrar con un Chinchon suma 0 puntos y el juego sigue; no ganas la partida en el acto. No se pegan cartas en los meles de otros jugadores. Cuando alguien cierra, cada jugador que queda tiene un turno para bajar sus propios meles y contar sus cartas sobrantes.' },
      { title: 'Salida y partida:', body: 'Quedas fuera con 76 puntos o mas. Si los dos ultimos jugadores activos quedan fuera en la misma ronda con el mismo total, juegan una ronda de muerte subita para decidir al ganador. El boton Cerrar esta siempre disponible en tu turno de descarte; un cierre falso deja tu mano boca arriba hasta que termina la ronda. De 2 a 7 jugadores.' },
    ],
  },
  {
    id: 'oneKillerRound',
    mode: 'Modo Ronda Mortal:',
    sections: [
      { title: 'Reglas:', body: '1 ronda. Solo cierra un Chinchon de 7 cartas. Quien gana se lleva 250 XP; el resto 0. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitacion o Partida rapida.' },
    ],
  },
  {
    id: 'smokingBreak',
    mode: 'Modo Pausa de Cigarro:',
    sections: [
      { title: 'Reglas:', body: 'Pausa de Cigarro usa las reglas clásicas, con un reloj de 17 segundos por turno que empieza cuando es tu turno (juega solo al acabarse el tiempo), y quedas fuera a 51 — turnos de ritmo rápido. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitación o Partida rápida.' },
    ],
  },
  {
    id: 'poker',
    mode: 'Chin-Poquer:',
    sections: [
      { title: 'Reglas:', body: 'Chin-Poquer es una carrera de 5 manos con ticket. Cada jugador empieza con 1.000 fichas de juego (nunca monedas). Cada mano pone un ante de 50, luego una apuesta de apertura y turnos normales de Chinchon con una subida a mitad de mano. Un cierre legal es el showdown: el sobrante mas bajo gana el bote; un Chinchon de 7 cartas gana a cualquier otro cierre. Las escaleras pueden pasar del 12 al 1, y el 1 de Oros comodin vale 0. Gratis para cuentas registradas: 3 tickets al dia.' },
    ],
  },
];

function rulesForLang(l) {
  const base = (l === 'es' ? RULES_ES : RULES_EN).map((g) => ({ ...g, sections: g.sections.slice() }));
  const have = new Set(base.map((g) => g.mode));
  const catalog = Array.isArray(state.gameModeCatalog) ? state.gameModeCatalog : [];
  for (const row of catalog) {
    if (!row || !row.rulesHeadings) continue;
    const heading = l === 'es' ? row.rulesHeadings.es : row.rulesHeadings.en;
    if (have.has(heading)) continue;
    const sum = row.rulesSummary || row.descriptions || {};
    const body = l === 'es' ? (sum.es || sum.en) : (sum.en || '');
    if (!body) continue;
    base.push({ id: row.id, mode: heading, sections: [{ title: l === 'es' ? 'Reglas:' : 'Rules', body }] });
    have.add(heading);
  }
  return base;
}

// Each device keeps its own language. It is saved on this device (never sent
// to the server), so a refresh or a phone reloading a backgrounded tab mid-hand
// comes back in the same language. (Nov 3, 2026: before, `lang` reset to
// English on every page load, so a Spanish table "switched" to English mid-round
// after a reload and stayed that way.)
const LANG_KEY = 'chinchonLang';
function loadLang() {
  const path = (typeof location !== 'undefined' && location.pathname) || '';
  try {
    if (/^\/es\/?$/.test(path)) {
      try { localStorage.setItem(LANG_KEY, 'es'); } catch { /* private mode */ }
      return 'es';
    }
    return localStorage.getItem(LANG_KEY) === 'es' ? 'es' : 'en';
  } catch { return /^\/es\/?$/.test(path) ? 'es' : 'en'; }
}
let lang = loadLang();
const t = (key) => (I18N[lang] && I18N[lang][key]) || I18N.en[key];
let soonState = { announcements: [], canEditAnnouncements: false };
let soonEditorOpen = false;


// Nov 8, 2026 (Dannel): server errors under the hand go through the EN/ES
// tables. Unknown errors stay visible as sent.
const ERR_KEYS = {
  'not your turn': 'errNotYourTurn',
  'not the draw phase': 'errNotDrawPhase',
  'not the discard phase': 'errNotDiscardPhase',
  'you do not hold that card': 'errNotHoldCard',
  'the closing discard cannot be in a combination': 'errClosingDiscard',
  'read the rule first': 'errReadRule',
  'that leftover would take you over 100': 'errOver100',
  'throwing this card does not close': 'closeThrowNo',
  'lay out your combinations to close': 'needMeld',
};
window.__errText = (raw, tr) => (ERR_KEYS[raw] ? tr(ERR_KEYS[raw]) : String(raw || ''));
// A turn/phase error is stale (a double tap, or a tap racing the poll) when the
// state it complained about has already moved on: never show it then.
window.__staleActionError = (raw, sentKey, nowKey) => (raw === 'not your turn' || raw === 'not the draw phase' || raw === 'not the discard phase') && sentKey !== nowKey;
// The status line belongs to the turn/phase it was written in.
window.__statusKey = (v) => (v ? [v.round, v.turnSeat, v.phase, !!v.isYourTurn].join('|') : '');

// Snapshot used by the post-match summary after Leave clears the room view.
let postMatchSummary = null;
const state = {
  code: null,
  seatId: null,
  view: null,
  pollTimer: null,
  selected: new Set(),
  handOrder: [],
  swapPick: null,
  closePick: null,
  chatSeen: 0,
  lobbyToken: null,
  lobbyName: null,
  sessionToken: null,
  cardDeck: 'stained-glass',
  unlockedDecks: ['stained-glass', 'classic'],
};

const $ = (id) => {
  const el = document.getElementById(id);
  if (!el) return { classList: { add() {}, remove() {}, toggle() {} }, textContent: '', onclick: null, addEventListener() {} };
  return el;
};

// Resume token: remember each room's seat on this device so a dropped player
// can rejoin their SAME seat by reopening the (seat-embedded) link or just the
// room code on the same phone.
// Nov 29, 2026 (crash rejoin): the saved value is { seatId, token, at }. Older
// saves were the bare seat id; readSeat still understands them.
const SEAT_KEY_RE = /^chinchon:([A-Z]{4})$/;
const SAVED_SEAT_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const PAUSED_SEAT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
function persistSeat(code, seatId, token) {
  if (!code || !seatId) return;
  const paused = !!(state.view && state.view.paused);
  try { localStorage.setItem('chinchon:' + code, JSON.stringify({ seatId, token: token || null, at: Date.now(), paused })); } catch { /* ignore */ }
}
function readSeat(code) {
  let raw = null;
  try { raw = localStorage.getItem('chinchon:' + code); } catch { return null; }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === 'object' && v.seatId) return { code, seatId: String(v.seatId), token: v.token || null, at: Number(v.at) || 0, paused: !!v.paused };
  } catch { /* a bare seat id from an older save */ }
  return { code, seatId: String(raw), token: null, at: 0, paused: false };
}
// Every seat saved on this device, newest first, dropping stale ones.
function savedSeats() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const m = SEAT_KEY_RE.exec(localStorage.key(i) || '');
      if (!m) continue;
      const s = readSeat(m[1]);
      const maxAge = s && s.paused ? PAUSED_SEAT_MAX_AGE_MS : SAVED_SEAT_MAX_AGE_MS;
      if (s && s.at && Date.now() - s.at < maxAge) out.push(s);
    }
  } catch { /* private mode */ }
  return out.sort((a, b) => b.at - a.at);
}
function clearSeat(code) {
  try { localStorage.removeItem('chinchon:' + code); } catch { /* ignore */ }
}
// Crash rejoin, same device: ask for a saved seat back (seat id + token +
// this device's lobby identity) and drop straight into the game, no prompts.
// Only a game still in play is resumed. Returns true when it took us in.
async function autoReclaim(onlyCode) {
  const lobbySaved = loadLobby();
  const list = onlyCode ? [readSeat(onlyCode)].filter(Boolean) : savedSeats().slice(0, 3);
  for (const s of list) {
    const res = await postJson('/api/room/reclaim', {
      code: s.code, seatId: s.seatId, token: s.token, lobbyToken: lobbySaved && lobbySaved.token,
    }).then((r) => r.json().then((j) => ({ status: r.status, j }))).catch(() => null);
    if (!res) return false;
    if (res.status === 404) { clearSeat(s.code); continue; }
    const j = res.j || {};
    if (!j.ok || !j.started || j.gameOver) continue;
    state.code = j.code;
    state.seatId = j.seatId;
    state.sessionToken = j.token || null;
    state.sessionSeat = j.seatId;
    state.lobbyToken = (lobbySaved && lobbySaved.token) || null;
    state.lobbyName = (lobbySaved && lobbySaved.name) || j.name || null;
    persistSeat(j.code, j.seatId, j.token);
    clearInterval(lobbyTimer);
    enterGame();
    return true;
  }
  return false;
}
// Room link (Oct 18, 2026): https://<origin>/?room=CODE takes whoever opens it
// to that room. The name is still the gate: no saved name -> the landing name
// entry first, then the join. Pure helpers so test/share-link.test.js can run them.
window.__roomLinkFor = (origin, code) => origin + '/?room=' + encodeURIComponent(code);
window.__roomFromSearch = (search) => { const c = String(new URLSearchParams(search).get('room') || '').trim().toUpperCase(); return /^[A-Z]{4}$/.test(c) ? c : null; };
// ----------------------------------------------------------- lobby wiring

function show(panel) {
  $('globby').classList.add('hidden');
  $('lobby').classList.add('hidden');
  $('game').classList.add('hidden');
  $('gameplay').classList.add('hidden'); // rules overlay is an overlay too
  $('postmatch-xp').classList.add('hidden');
  if ($('guided')) $('guided').classList.add('hidden');
  if (panel && panel.id === 'displaced-panel') {
    // displaced-panel lives inside #game; hiding #game made it a black screen.
    $('game').classList.remove('hidden');
  }
  panel.classList.remove('hidden');
}

// Lobby room-setup panes (create vs join). Replaces the old multi/solo tabs.
function applyCreateGuestState() {
  const isGuest = !state.account;
  const banner = $('create-guest-banner');
  const choices = $('create-choices');
  if (banner) {
    banner.classList.toggle('hidden', !isGuest);
    if ($('create-guest-msg')) $('create-guest-msg').textContent = t('guestHostLiveMsg');
    if ($('create-guest-signup')) $('create-guest-signup').textContent = t('signUpLink');
  }
  if (choices) {
    choices.classList.toggle('guest-disabled', isGuest);
    choices.querySelectorAll('button, select, input').forEach((el) => { el.disabled = isGuest; });
  }
}
function showCreatePane() {
  $('create-pane').classList.remove('hidden');
  $('join-pane').classList.add('hidden');
  $('solo-pane').classList.add('hidden');
  // Reset to the initial create choices (hide any in-progress private dialogue).
  $('create-choices').classList.remove('hidden');
  updateDeckLines();
  fillGameModes();
  applyCreateGuestState();
  $('room-info').classList.add('hidden');
  $('room-waiting').textContent = '';
  // Drop any pending learning-session intent when returning to a normal create.
  const lm = $('lobby-msg'); if (lm) lm.textContent = '';
}
function showSoloPane() {
  $('solo-pane').classList.remove('hidden');
  $('create-pane').classList.add('hidden');
  $('join-pane').classList.add('hidden');
  $('room-info').classList.add('hidden');
  updateDeckLines();
  fillSoloBots();
  fillGameModes();
}
// Solo bots (Dec 14, 2026): 1 is free; 2 to 6 need the 'more-bots' unlock
// (or coins off, full access, the pass). The server checks again.
function canMoreBots() {
  const c = state.coins;
  if (!c || !c.enabled) return true;
  const it = Array.isArray(c.catalog) ? c.catalog.find((x) => x.id === 'more-bots') : null;
  return !!(it && it.open);
}
// Minus 10 and Chinchon need the 'game-modes' unlock (or coins off, full
// access, the pass). Classic stays free. The server checks again.
function canExtraModes() {
  const c = state.coins;
  if (!c || !c.enabled) return true;
  const it = Array.isArray(c.catalog) ? c.catalog.find((x) => x.id === 'game-modes') : null;
  return !!(it && it.open);
}
function canHostSmokingBreak() { return fullAccess() || passActive(); }
// One Killer Round hosting needs Premier Pass or full access. Coins off opens it.
function canHostKillerRound() {
  const c = state.coins;
  if (!c || !c.enabled) return true;
  return fullAccess() || passActive();
}
function modeLabelOf(mode) {
  if (mode === 'minus10') return t('modeMinus10');
  if (mode === 'chinchon') return t('modeChinchon');
  if (mode === 'oneKillerRound') return t('modeOneKillerRound');
  if (mode === 'smokingBreak') return t('modeSmokingBreak');
  if (mode === 'poker') return t('modePoker');
  return t('modeClassic');
}
function modeExplainText(id) {
  const row = Array.isArray(state.gameModeCatalog) ? state.gameModeCatalog.find((x) => x && x.id === id) : null;
  if (row && row.descriptions) return lang === 'es' ? (row.descriptions.es || row.descriptions.en) : row.descriptions.en;
  const key = id === 'minus10' ? 'modeExplainMinus10'
    : id === 'chinchon' ? 'modeExplainChinchon'
    : id === 'oneKillerRound' ? 'modeExplainOneKillerRound'
    : id === 'smokingBreak' ? 'modeExplainSmokingBreak'
    : id === 'poker' ? 'modeExplainPoker'
    : 'modeExplainClassic';
  return t(key);
}
function renderModeExplains() {
  for (const kind of ['solo', 'create']) {
    const sel = $(kind + '-game-mode');
    const out = $(kind + '-mode-explain');
    if (!sel || !out) continue;
    out.textContent = modeExplainText(sel.value || 'classic');
  }
}
function fillGameModes() {
  const open = canExtraModes();
  const passOpen = canHostSmokingBreak();
  const killerOpen = canHostKillerRound();
  for (const id of ['solo-game-mode', 'create-game-mode']) {
    const sel = $(id);
    if (!sel || !sel.options) continue;
    for (const opt of sel.options) {
      if (opt.value === 'minus10' || opt.value === 'chinchon') opt.disabled = !open;
      if (opt.value === 'smokingBreak') opt.disabled = !passOpen;
      if (opt.value === 'oneKillerRound') {
        opt.disabled = !killerOpen;
        opt.textContent = t('modeOneKillerRound');
        opt.title = t('killerModeHint');
      }
    }
    if (!open && (sel.value === 'minus10' || sel.value === 'chinchon')) sel.value = 'classic';
    if (!passOpen && sel.value === 'smokingBreak') sel.value = 'classic';
    if (!killerOpen && sel.value === 'oneKillerRound') sel.value = 'classic';
    if (!sel._modeExplainBound) {
      sel.addEventListener('change', () => { renderModeExplains(); renderPokerTickets(); });
      sel._modeExplainBound = true;
    }
  }
  // One shop line covers every locked extra mode. Pass or the Extra Game
  // Modes pack opens Minus 10 and Chinchon; Pass opens One Killer Round
  // and Smoking Break. Joiners never need either.
  const extraLocked = !open || !passOpen || !killerOpen;
  const soloHint = $('solo-modes-shop');
  const createHint = $('create-modes-shop');
  const pokerOn = pokerModeSelected('solo') || pokerModeSelected('create');
  if (soloHint) soloHint.classList.toggle('hidden', !extraLocked || pokerModeSelected('solo'));
  if (createHint) createHint.classList.toggle('hidden', !extraLocked || pokerModeSelected('create'));
  void pokerOn;
  renderModeExplains();
  renderPokerTickets();
  if (($('solo-game-mode') && $('solo-game-mode').value === 'poker') || ($('create-game-mode') && $('create-game-mode').value === 'poker')) {
    refreshPokerStatus();
  }
}
function refreshPokerStatus() {
  return fetch('/api/poker/me', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => {
    if (j && j.signedIn) state.pokerStatus = j;
    if (j && j.leaderboard) state.pokerLeaderboard = j.leaderboard;
    renderPokerTickets();
  }).catch(() => null);
}
function pokerTicketState() {
  if (state.pokerStatus) return state.pokerStatus;
  if (state.account && state.poker) return state.poker;
  return null;
}
function renderPokerTickets() {
  const signedIn = !!(state.account && state.account.id);
  for (const kind of ['solo', 'create']) {
    const sel = $(kind + '-game-mode');
    const out = $(kind + '-poker-tickets');
    if (!sel || !out) continue;
    const on = sel.value === 'poker';
    out.classList.toggle('hidden', !on);
    if (!on) continue;
    if (!signedIn) {
      out.textContent = t('pokerGuestPrompt');
      continue;
    }
    const st = pokerTicketState();
    const n = st && Number.isFinite(st.tickets) ? st.tickets : 3;
    out.textContent = n > 0 ? t('pokerTicketsLeft').replace('{n}', String(n)) : t('pokerNoTickets');
  }
  renderPokerDeckLock();
}
function pokerModeSelected(kind) {
  const sel = $(kind + '-game-mode');
  return !!(sel && sel.value === 'poker');
}
function renderPokerDeckLock() {
  for (const kind of ['solo', 'create']) {
    const note = $(kind + '-poker-deck');
    const on = pokerModeSelected(kind);
    if (note) {
      note.classList.toggle('hidden', !on);
      if (on) note.textContent = t('pokerClassicDeck') + ' — ' + t('pokerClassicDeckNote');
    }
    const pickRow = $(kind === 'solo' ? 'solo-deck-row' : 'create-deck-row');
    if (on && pickRow) pickRow.classList.add('hidden');
    const shopHint = $(kind + '-modes-shop');
    if (on && shopHint) shopHint.classList.add('hidden');
  }
  const soloLine = $('deck-picker-solo');
  if (pokerModeSelected('solo') && soloLine) soloLine.classList.add('hidden');
  for (const kind of ['solo', 'create']) {
    const row = $(kind + '-poker-hand-row');
    if (row) row.classList.toggle('hidden', !pokerModeSelected(kind));
  }
}
function selectedPokerHandSize(kind) {
  const sel = $((kind === 'solo' ? 'solo' : 'create') + '-poker-hand');
  return sel && sel.value === '5' ? 5 : 7;
}
function pokerHandTarget(v) {
  return v && v.gameMode === 'poker' && Number(v.handSize) === 5 ? 5 : 7;
}
function fillSoloBots() {
  const sel = $('solo-bots');
  if (!sel) return;
  const more = canMoreBots();
  const keep = parseInt(sel.value, 10) || 1;
  sel.innerHTML = '';
  for (let n = 1; n <= (more ? 6 : 1); n++) {
    const o = document.createElement('option');
    o.value = String(n); o.textContent = String(n);
    sel.appendChild(o);
  }
  sel.value = String(more ? keep : 1);
  sel.disabled = !more;
  $('solo-bots-shop').classList.toggle('hidden', more);
}
function showWaitingView() {
  $('create-pane').classList.add('hidden');
  $('join-pane').classList.add('hidden');
  $('solo-pane').classList.add('hidden');
  $('room-info').classList.remove('hidden');
  $('share-link-row').classList.add('hidden'); // only the host's create path shows it
}

// The host's room link, with Copy link and (where the device has one) Share.
function showShareLink(code) {
  const url = window.__roomLinkFor(location.origin, code);
  $('share-link').value = url;
  $('share-link-row').classList.remove('hidden');
  $('btn-share-link').classList.toggle('hidden', typeof navigator.share !== 'function');
}
$('btn-copy-link').onclick = () => {
  const url = $('share-link').value;
  const fallback = () => { $('share-link').select(); try { document.execCommand('copy'); } catch { /* ignore */ } };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).catch(fallback);
  else fallback();
};
$('btn-share-link').onclick = () => {
  if (typeof navigator.share !== 'function') return;
  navigator.share({ title: 'Chinchon', url: $('share-link').value }).catch(() => null);
};

function showJoinPane() {
  $('join-pane').classList.remove('hidden');
  $('create-pane').classList.add('hidden');
  $('solo-pane').classList.add('hidden');
}

function applyLang() {

  document.documentElement.lang = lang;
  $('title').textContent = t('title');
  if (window.ChinchonLegal) window.ChinchonLegal.renderChrome(lang);
  else document.title = lang === 'es' ? 'Play Chinchón — Juego de Cartas Español Online' : 'Play Chinchón Online — Spanish Card Game in Your Browser';
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  });
  // Dec 31, 2026 (Dannel): the "play free" sentence sits on its own line
  // under "Gin Rummy's Spanish-deck cousin".
  const tagline = document.getElementById('tagline');
  const tagParts = tagline && String(t('tagline')).match(/^(.*?)(?: \u2014 |: )(.*)$/);
  if (tagParts && tagline.append) {
    tagline.textContent = '';
    tagline.append(tagParts[1], document.createElement('br'), tagParts[2].charAt(0).toUpperCase() + tagParts[2].slice(1));
  }
  if (state.coins) renderCoins();
  fillGameModes();
  fillCountrySelects();
  if (accountIsOpen()) renderAccountModal();
  if (typeof paintLandingPreview === 'function') paintLandingPreview();
  const landingRules = document.getElementById('btn-landing-rules');
  if (landingRules) {
    landingRules.setAttribute('href', '#home-guide');
    landingRules.setAttribute('aria-label', t('howToPlayChinchon'));
    landingRules.setAttribute('title', t('howToPlayChinchon'));
  }
  const lobbyRules = document.getElementById('btn-rules-top');
  if (lobbyRules) lobbyRules.setAttribute('aria-label', t('rules'));
  const lobbyExit = document.getElementById('btn-leave-lobby');
  if (lobbyExit) lobbyExit.setAttribute('aria-label', t('lobbyExit'));
  const rulesPane = document.getElementById('gameplay');
  const rulesClose = document.getElementById('btn-gameplay-close');
  if (rulesClose && rulesPane && !rulesPane.classList.contains('hidden')) {
    rulesClose.dataset.i18n = state.rulesFrom === 'lobby' ? 'backToLobby' : 'back';
    rulesClose.textContent = t(rulesClose.dataset.i18n);
  }
  updateDeckLines();
  if (typeof fillGameModes === 'function') fillGameModes();
  if ($('name-preview') && !$('lobby-enter').classList.contains('hidden')) updateNamePreview();
  updateAuthAppear();
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    if (key) el.placeholder = t(key);
  });
  const meldZoomClose = document.getElementById('meld-zoom-close');
  if (meldZoomClose) meldZoomClose.setAttribute('aria-label', t('meldZoomClose'));
  renderQuickPlay(); // Quick Play labels and the open-seat hint follow the language
  renderShuffledPlay();
  renderPlayerOfMonth();
  renderAnnouncements();
  fillPromoInputs();
  renderShopPromo();
  renderShopFootnotes();
  // Re-render game if we're already in it (so labels update live).
  if (state.view) render();
  if (postMatchSummary && $('postmatch-xp') && !$('postmatch-xp').classList.contains('hidden')) {
    renderPostMatchSummary();
  }
}

// R59: re-draw names already on screen when the viewer switches language.
function redrawNamesForLang() {
  try {
    if (state.view && typeof render === 'function') {
      const log = $('chat-log');
      if (log) log.innerHTML = '';
      _animState.chatSeen = 0;
      if (state.view.started) render(state.view);
      else poll();
    }
  } catch (_) { /* not at a table */ }
  try {
    if (state.lobbyToken && !$('lobby-main').classList.contains('hidden')) {
      lobbyV = null;
      const log = $('lobby-chat-log');
      if (log) log.innerHTML = '';
      lobbyChatSeen = 0;
      lobbyChatPrimed = false;
      lobbyPoll();
    }
  } catch (_) { /* not in the lobby */ }
}

// Language selector. One function for every .lang-btn (landing and the Rules
// screen): set the language, light the matching button in BOTH toggles, translate
// the page, and re-draw the rules text if the Rules screen is open.
function setLang(l) {
  lang = l === 'es' ? 'es' : 'en';
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
  document.querySelectorAll('.lang-btn').forEach((x) => x.classList.toggle('active', x.dataset.lang === lang));
  applyLang();
  const rules = $('gameplay');
  if (rules && !rules.classList.contains('hidden')) renderGameplayRules();
  if (typeof redrawNamesForLang === 'function') redrawNamesForLang(); // R59: guest labels follow the viewer's language
}
document.querySelectorAll('.lang-btn').forEach((b) => {
  b.onclick = () => setLang(b.dataset.lang);
});

let creatingRoom = false;
function createRoomLocked(bots, mode = 'multi') {
  if (creatingRoom) return;
  creatingRoom = true;
  $('btn-create-room').disabled = true;
  const status = $('create-status');
  if (status) status.textContent = 'Creating room…';
  createRoom('private', bots, mode, mode === 'multi' ? createDeckChoice() : undefined).finally(() => {
    creatingRoom = false;
    $('btn-create-room').disabled = false;
  });
}
// One Create room button (R48, Dec 4, 2026): humans only, join by code or link.
$('btn-create-room').onclick = () => createRoomLocked(0);

function selectedGameMode(roomKind) {
  const id = roomKind === 'solo' ? 'solo-game-mode' : 'create-game-mode';
  const el = $(id);
  const value = el && el.value;
  if ((value === 'minus10' || value === 'chinchon') && canExtraModes()) return value;
  if (value === 'smokingBreak' && canHostSmokingBreak()) return value;
  if (value === 'oneKillerRound' && canHostKillerRound()) return value;
  if (value === 'poker') return 'poker';
  return 'classic';
}

function pokerStartBlocked(status) {
  if (!state.account) {
    const msg = t('pokerGuestPrompt');
    if (status) status.textContent = msg;
    const soloMsg = $('solo-poker-tickets');
    if (soloMsg) { soloMsg.classList.remove('hidden'); soloMsg.textContent = msg; }
    return true;
  }
  const tickets = state.pokerStatus && Number.isFinite(state.pokerStatus.tickets) ? state.pokerStatus.tickets : 3;
  if (tickets < 1) {
    if (status) status.textContent = t('pokerNoTickets');
    return true;
  }
  return false;
}
async function createRoom(visibility, bots, mode = 'multi', deck) {
  const status = $('create-status');
  const name = state.lobbyName || 'Host';
  const payload = { mode, name, visibility, bots, lobbyToken: state.lobbyToken, gameMode: selectedGameMode(mode) };
  if (payload.gameMode === 'poker' && pokerStartBlocked(status)) return;
  // The host's deck from the Create room screen (Dec 16, 2026), or solo's
  // deck: sent only if this player owns it (the server checks too).
  if (deck && deckIsUnlocked(deck)) {
    payload.deck = deck;
  }
  if (payload.gameMode === 'poker') {
    payload.deck = 'classic';
    payload.handSize = selectedPokerHandSize(mode);
  }
  const res = await postJson('/api/room/new', payload).then((r) => r.json()).catch(() => null);
  if (!res || !res.code) {
    const msg = res && res.message && (res.message[lang] || res.message.en);
    if (status) status.textContent = msg || t('createRoomError');
    return;
  }
  state.code = res.code;
  state.seatId = res.seatId;
  state.sessionToken = null; // a new seat adopts its own token on the first poll
  persistSeat(res.code, res.seatId);
  // Always surface the room code and the waiting panel, even if the server
  // response shape is unexpected — the player must see WHAT was created.
  $('room-code').textContent = res.code;
  showWaitingView();
  if (mode === 'multi') showShareLink(res.code);
  renderRoomDeck({ isHost: true, cardDeck: res.cardDeck || payload.deck || 'stained-glass', unlockedDecks: state.unlockedDecks });
  $('create-choices').classList.add('hidden');
  if (status) status.textContent = 'Room ' + res.code + ' — waiting for players…';
  const seatEl = $('room-seatid');
  if (seatEl && res.seatId) seatEl.textContent = 'SeatID: ' + res.seatId.slice(-3);
  if (res.pending) {
    const secs = res.pending.secondsLeft;
    $('room-waiting').textContent = secs != null
      ? t('matchStartsIn').replace('{s}', String(secs))
      : t('waitingForMatch');
    wireHostStart();
    watchRoom().catch(() => null);
    state.pollTimer = setInterval(watchRoom, 1500);
  } else {
    clearInterval(state.pollTimer);
    enterGame();
  }
}

// Wire the host's Start game button. It persists across polls (watchRoom only
// toggles .hidden each tick). Called from BOTH the create and join paths: it
// used to be wired only after a join, so the creator of a room clicked "Start
// game" and nothing happened until the 60s countdown ran out.
function wireHostStart() {
  const startBtn = $('btn-host-start');
  if (!startBtn) return;
  startBtn.disabled = false; // a previous room may have left it disabled
  startBtn.onclick = async () => {
    startBtn.disabled = true;
    const res2 = await postJson('/api/room/start', { code: state.code, seat: state.seatId }).then((r) => r.json()).catch(() => ({ error: t('startFailed') }));
    if (res2.error) {
      $('room-waiting').textContent = res2.error;
      startBtn.disabled = false;
      return;
    }
    $('room-waiting').textContent = t('matchStarting');
    // Go straight in rather than waiting for the next 1.5s watch tick.
    watchRoom().catch(() => null);
  };
  wireShuffledReshuffle();
}

function renderShuffledReshuffle(res) {
  const btn = $('btn-shuffled-reshuffle');
  if (!btn) return;
  const show = !!(res && res.shuffledPlay && !res.started && res.isHost && (res.reshufflesLeft || 0) > 0);
  btn.classList.toggle('hidden', !show);
  btn.disabled = false;
  if (show) btn.textContent = t('shuffledReshuffle');
}

function wireShuffledReshuffle() {
  const btn = $('btn-shuffled-reshuffle');
  if (!btn) return;
  btn.disabled = false;
  btn.onclick = async () => {
    btn.disabled = true;
    const res = await postJson('/api/room/reshuffle', { code: state.code, seat: state.seatId }).then((r) => r.json()).catch(() => ({ error: t('startFailed') }));
    if (!res || res.error) {
      $('room-waiting').textContent = (res && res.error) || t('startFailed');
      btn.disabled = false;
      return;
    }
    if (res.roll) applyShuffledLook(res.roll);
    btn.classList.add('hidden');
    watchRoom().catch(() => null);
  };
}

// Voice-call link (Nov 3, 2026; Nov 28, 2026: any seated human can set or
// change it in the waiting room or at the table). Everyone sees a "Join
// call" button once a link is saved. The server validates every link.
function voiceLinkText(link, short) {
  if (!(link && link.url)) return '';
  return short ? `🎙 ${t('joinCall')} · ${link.host}` : `🎙 ${t('joinVoiceCall')} · ${link.host}`;
}
function paintJoinCall(a, link, short) {
  if (!a) return;
  const has = !!(link && link.url);
  a.classList.toggle('hidden', !has);
  if (!has) { a.removeAttribute('href'); a.textContent = ''; return; }
  if (a.getAttribute('href') !== link.url) a.setAttribute('href', link.url);
  a.textContent = voiceLinkText(link, short);
}
function renderVoiceCall(link) {
  paintJoinCall($('btn-voice-call'), link, false);
}
function canEditVoiceLink(res) {
  return !!(res && state.seatId && !res.spectator);
}
function renderVoiceLinkRow(res) {
  const row = $('voice-link-row');
  if (!row) return;
  const link = res.voiceLink;
  const canEdit = canEditVoiceLink(res) || !!res.isHost;
  row.classList.toggle('hidden', !canEdit && !(link && link.url));
  $('voice-link-edit').classList.toggle('hidden', !canEdit);
  const input = $('voice-link-input');
  if (canEdit && document.activeElement !== input && !input.dataset.dirty) input.value = link && link.url ? link.url : '';
  if (!$('voice-link-msg').dataset.error) {
    $('voice-link-msg').textContent = link && link.url ? `${t('voiceLinkSaved')}: ${link.host}` : (canEdit ? '' : t('voiceLinkNone'));
  }
}
async function saveVoiceLink(input, msg) {
  if (!input || !msg) return;
  const r = await postJson('/api/room/voice', { code: state.code, seat: state.seatId, url: input.value })
    .then((x) => x.json()).catch(() => ({ error: 'network error' }));
  if (r.error) { msg.dataset.error = '1'; msg.textContent = r.error; return; }
  delete msg.dataset.error; delete input.dataset.dirty;
  input.value = r.voiceLink ? r.voiceLink.url : '';
  msg.textContent = r.voiceLink ? `${t('voiceLinkSaved')}: ${r.voiceLink.host}` : '';
  if (state.view) {
    state.view.voiceLink = r.voiceLink || null;
    renderVoiceCall(state.view.voiceLink);
    renderTableVoice(state.view);
  }
}
$('voice-link-input').oninput = () => { $('voice-link-input').dataset.dirty = '1'; };
$('btn-voice-save').onclick = () => saveVoiceLink($('voice-link-input'), $('voice-link-msg'));
$('table-voice-input').oninput = () => { $('table-voice-input').dataset.dirty = '1'; };
$('btn-table-voice-save').onclick = () => saveVoiceLink($('table-voice-input'), $('table-voice-msg'));
$('btn-table-voice-edit').onclick = () => {
  const edit = $('table-voice-edit');
  if (!edit) return;
  const open = edit.classList.contains('hidden');
  edit.classList.toggle('hidden', !open);
  if (open) {
    const input = $('table-voice-input');
    if (input && !input.dataset.dirty && state.view && state.view.voiceLink) input.value = state.view.voiceLink.url;
    if (input) input.focus();
  }
};
function renderTableVoice(v) {
  const box = $('table-voice');
  if (!box || !box.classList) return;
  const started = !!(v && v.started);
  box.classList.toggle('hidden', !started);
  if (!started) return;
  const link = v.voiceLink;
  paintJoinCall($('btn-table-join-call'), link, true);
  const canEdit = canEditVoiceLink(v) || !!v.isHost;
  const editBtn = $('btn-table-voice-edit');
  if (editBtn) {
    editBtn.classList.toggle('hidden', !canEdit);
    editBtn.textContent = link && link.url ? t('changeCallLink') : t('addCallLink');
  }
  const input = $('table-voice-input');
  if (canEdit && input && document.activeElement !== input && !input.dataset.dirty) {
    input.value = link && link.url ? link.url : '';
  }
  const msg = $('table-voice-msg');
  if (msg && !msg.dataset.error) {
    msg.textContent = '';
  }
}

// Polls a pending room (host or joiner) and transitions into the game once it
// starts. If a private room expires with no humans, bounces back to the lobby.
// Errors are swallowed intentionally — the surrounding interval + explicit
// .catch() at each call site keep the watch alive across transient failures.
async function watchRoom() {
  let res;
  try {
    res = await fetch(`/api/state?code=${state.code}&seat=${state.seatId}${actQ('game')}`).then((r) => r.json());
  } catch { return; }
  if (!res || typeof res !== 'object') return;
  if (res.error === 'account-suspended') { suspendedOut(res); return; }
  if (res.gone || res.hostLeft) { noteHostLeftClosed(res); goToLobby(); return; }
  if (res.error === 'no such room' || res.error === 'room expired') { goToLobby(); return; }
  if (Array.isArray(res.unlockedDecks)) noteUnlockedDecks(res.unlockedDecks);
  if (res.hispaniaBack) state.hispaniaBack = res.hispaniaBack;
  else if (res.cardDeck !== 'hispania') state.hispaniaBack = null;
  noteCardDeck(res.cardDeck);
  if (res.shuffledPlay) applyShuffledLook({ deck: res.cardDeck, back: res.cardBack || (shuffledLook && shuffledLook.back), table: 'red-hot', redHot: true, botDifficulty: res.botDifficulty, hispaniaBack: res.hispaniaBack });
  else if (shuffledLook) applyShuffledLook(shuffledLook);
  if (res.started) { stopRedHotWaitShow(true); clearInterval(state.pollTimer); enterGame(); return; }
  // Still waiting: seat cards (who's in), ready-up, reactions, the deck
  // preview, join toasts and the countdown (Nov 29, 2026).
  renderSeatCards(res);
  renderVoiceLinkRow(res);
  renderRoomDeck(res);
  renderWaitingRoom(res);
  paintWatching($('room-watching'), res.watchingCount, !!res.potmTiebreak);
  renderShuffledReveal(res);
  const secs = res.pending ? res.pending.secondsLeft : null;
  $('room-waiting').textContent = res.waitingForLive ? t('shuffledPlayWait')
    : (secs != null ? t('matchStartsIn').replace('{s}', String(secs)) : t('waitingForMatch'));
  // Show/hide the host start button each poll; the handler itself is wired once.
  const startBtn = $('btn-host-start');
  if (startBtn) {
    const humans = (res.lobby || []).filter((p) => !p.isBot).length;
    // R48: Start needs two humans. Shuffled Play keeps Start available while
    // waiting so the host can fill remaining seats with bots and begin.
    const show = res.isHost && (humans >= 2 || !!res.shuffledPlay);
    startBtn.classList.toggle('hidden', !show);
    startBtn.disabled = false;
    if (res.shuffledPlay) startBtn.textContent = t('shuffledStartFill');
  }
  renderShuffledReshuffle(res);
}

$('btn-join').onclick = () => {
  const code = $('join-code').value.trim().toUpperCase();
  if (!code) { $('join-msg').textContent = 'Enter the room code.'; return; }
  joinByCode(code);
};

// Join a room by code: the Join room button and the room link both land here.
// A bad, expired or full code shows the server's error on the join pane.
async function joinByCode(code) {
  primeRedHotWaitAudio(); // iOS: unlock wait audio during this tap, before the join fetch
  const name = state.lobbyName || $('lobby-name').value.trim() || t('player');
  // Crash rejoin: a seat saved on this device for this room is offered first.
  // If it is gone (the code now names a new room), join normally; in a game
  // already under way the server then matches the same name to a dropped seat.
  const saved = readSeat(code);
  let res = null;
  if (saved) {
    res = await postJson('/api/room/join', { code, name, lobbyToken: state.lobbyToken, seatId: saved.seatId, token: saved.token }).then((r) => r.json()).catch(() => null);
    if (!res || res.error) { clearSeat(code); res = null; }
  }
  if (!res) res = await postJson('/api/room/join', { code, name, lobbyToken: state.lobbyToken }).then((r) => r.json());
  // A live seat with this name: say so in the player's language (EN/ES).
  if (res.code === 'seat-live') res.error = t('seatLive');
  if (res.error) {
    clearInterval(lobbyTimer);
    show($('lobby'));
    showJoinPane();
    $('join-code').value = code;
    $('join-msg').textContent = serverMsg(res);
    return;
  }
  state.code = code;
  state.seatId = res.seatId;
  state.sessionToken = null; // adopts the seat's (possibly rotated) token on the first poll
  persistSeat(code, res.seatId, res.token);
  // Make sure the lobby panel (which holds the waiting view) is visible.
  show($('lobby'));
  // Joining an already-started room -> straight into the game; a pending one
  // (public countdown or private-humans) -> watch until it starts.
  const st = await fetch(`/api/state?code=${code}&seat=${res.seatId}`).then((r) => r.json()).catch(() => null);
  if (st && st.started) { enterGame(); return; }
  // Show the room-info waiting view and watch.
  $('room-code').textContent = code;
  const seatEl = $('room-seatid');
  if (seatEl && res.seatId) seatEl.textContent = 'SeatID: ' + res.seatId.slice(-3);
  showWaitingView();
  showShareLink(code);
  wireHostStart();
  watchRoom().catch(() => null);
  state.pollTimer = setInterval(watchRoom, 1500);
}

// ----------------------------------------------------------- game wiring

async function enterGame() {
  stopRedHotWaitShow(true);
  state.hostPicksDeck = false; // the deck is locked once the game starts
  rememberPlaying();
  show($('game'));
  $('room-info').classList.add('hidden');
  // Room chat starts contracted on every join / start; the player opens it.
  setChatOpen(false);
  _chatUnread = 0;
  renderChatBadge();
  // Replace (never stack) the timer: watchRoom's interval, or a second
  // enterGame() from an overlapping watch tick, must not leave a poller behind.
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(poll, 1200);
  startTurnClockTicker();
  // A brand-new deal in this tab starts the step cursor at 0 so the opening
  // draws replay. A refresh restores the saved cursor and must not reshuffle.
  state.freshDeal = stepCursor() == null;
  if (state.freshDeal) saveStepCursor(0);
  await poll();
}

// Watched turns (Oct 8, 2026). One number tunes the pace of every step.
const STEP_MS = 800;
const CATCHUP_MS = 250;

function stepStoreKey() { return 'chinchon-steps:' + (state.code || ''); }
function stepCursor() {
  // Memory is per room. A refresh has no memory, so the cursor comes back
  // from sessionStorage and the missed steps replay. A different room does not
  // inherit the previous cursor.
  if (state.stepCode !== state.code) {
    state.stepCode = state.code;
    state.stepCursor = null;
    state.seenSteps = new Set();
    try {
      const raw = sessionStorage.getItem(stepStoreKey());
      if (raw != null && raw !== '') {
        const n = Number(raw);
        if (Number.isFinite(n)) state.stepCursor = n;
      }
    } catch { /* private mode */ }
  }
  return state.stepCursor;
}
function saveStepCursor(n) {
  state.stepCode = state.code;
  state.stepCursor = n;
  try { sessionStorage.setItem(stepStoreKey(), String(n)); } catch { /* private mode */ }
}
// A refresh of this tab should come back into the same hand (sessionStorage
// dies with the tab, so a brand-new visit still opens on the landing page).
function rememberPlaying() {
  try {
    sessionStorage.setItem('chinchon-playing', JSON.stringify({
      code: state.code, seatId: state.seatId, lobbyToken: state.lobbyToken, lobbyName: state.lobbyName,
    }));
  } catch { /* private mode */ }
}
function clearPlaying() {
  try { sessionStorage.removeItem('chinchon-playing'); } catch { /* private mode */ }
}
function reducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
function cloneTable(v) {
  return {
    stockCount: v.stockCount,
    discardTop: v.discardTop ? { ...v.discardTop } : null,
    discardHistory: (v.discardHistory || []).map((c) => ({ ...c })),
    turnSeat: v.turnSeat,
    phase: v.phase,
    opponents: (v.opponents || []).map((o) => ({ ...o })),
    falseClose: v.falseClose ? { ...v.falseClose, hand: (v.falseClose.hand || []).map((c) => ({ ...c })) } : null,
    layoff: v.layoff ? JSON.parse(JSON.stringify(v.layoff)) : null,
  };
}
// The table follows the shadow while steps replay. The hand does not: yourHand,
// isYourTurn and the scoreboard stay whatever the server just said.
function shownView(live) {
  if (!state.shadow) return live;
  const sh = state.shadow;
  return {
    ...live,
    stockCount: sh.stockCount,
    discardTop: sh.discardTop,
    discardHistory: sh.discardHistory,
    turnSeat: sh.turnSeat,
    phase: sh.phase,
    opponents: sh.opponents,
    falseClose: sh.falseClose,
    layoff: sh.layoff,
    // A bot's close replays with a short "Closing…" beat on its seat first.
    closingSeat: sh.closingSeat != null ? sh.closingSeat : (live.closingSeat != null ? live.closingSeat : null),
  };
}
// Oct 29, 2026 (Dannel): YOUR TURN (banner and the marker over the table)
// waits until the watched replay has finished, so it never shows while a bot is
// still visibly moving. Controls still follow the server (§6a), only the words wait.
window.__yourTurnShown = (live, replaying) => !!(live && live.isYourTurn) && !replaying;
// Smoking Break: the 17s clock starts only when YOUR TURN is actually showing
// (bots finished replaying, deal/shuffle done). busy = replay/deal/shuffle.
window.__turnClockClientReady = (live, busy) => {
  if (!live || live.gameMode !== 'smokingBreak' || live.gameOver || live.roundEnd || live.paused) return false;
  if (!live.started) return false;
  if (!live.isYourTurn) return false;
  if (live.phase !== 'draw' && live.phase !== 'discard') return false;
  if (busy) return false;
  return true;
};
window.__turnClockShouldShow = (live, busy) => {
  if (!live || live.gameMode !== 'smokingBreak' || !Number.isFinite(live.turnDeadline)) return false;
  if (live.gameOver || live.roundEnd) return false;
  if (live.phase !== 'draw' && live.phase !== 'discard') return false;
  if (busy) return false;
  if (live.isYourTurn) return !!(live.started && (live.phase === 'draw' || live.phase === 'discard'));
  return true;
};
// Smoking Break table halo: remaining seconds from the live deadline, for every
// seat. Hidden on hold (no deadline), round end, and game over. Pause keeps the
// frozen value. Turn length comes from turnSeconds, never a hardcoded clock.
window.__tableTurnClockSeconds = (live, now) => {
  if (!live || !Number.isFinite(live.turnDeadline)) return null;
  const t = Number.isFinite(now) ? now : Date.now();
  return Math.max(0, Math.ceil((live.turnDeadline - t) / 1000));
};
window.__tableTurnClockShouldShow = (live, busy) => {
  if (!live || live.gameMode !== 'smokingBreak' || !Number.isFinite(live.turnDeadline)) return false;
  if (live.gameOver || live.roundEnd) return false;
  if (live.paused) return true;
  if (live.phase !== 'draw' && live.phase !== 'discard') return false;
  if (busy) return false;
  return true;
};
window.__tableTurnClockFrac = (live, now) => {
  if (!live || !Number.isFinite(live.turnDeadline)) return null;
  const t = Number.isFinite(now) ? now : Date.now();
  const left = Math.max(0, Math.ceil((live.turnDeadline - t) / 1000));
  const total = Number.isFinite(live.turnSeconds) && live.turnSeconds > 0 ? live.turnSeconds : null;
  if (total == null) return 1;
  return Math.max(0, Math.min(1, left / total));
};
// Dec 15, 2026 (Dannel): while a watched turn replays, the lay-off board (which
// replaces your hand) waits for the replayed close to reach the table.
window.__layoffShown = (live, shown, replaying) => [live, replaying ? shown : live].every((x) => !!(x && x.layoff && (x.layoff.phase === 'layoff' || x.layoff.done)));
// Dec 18, 2026 (Dannel): any card already laid onto the table (during your own
// close, lay-off, or the replay into round-end) must never flash back into #hand.
window.__tabledHandIds = (live, shown) => {
  const ids = new Set();
  for (const src of [live && live.layoff, live && live.finalTable, shown && shown.layoff]) {
    if (!src || !Array.isArray(src.table)) continue;
    for (const meld of src.table) {
      if (!Array.isArray(meld)) continue;
      for (const c of meld) if (c && c.id) ids.add(c.id);
    }
  }
  return ids;
};
function mySeat() {
  const v = state.view;
  const me = v && v.opponents && v.opponents.find((o) => o.isYou);
  return me ? me.seat : null;
}
function applyWatchStep(sh, step) {
  const opp = (sh.opponents || []).find((o) => o.seat === step.seat);
  const bump = (n) => { if (opp) opp.handCount = Math.max(0, (opp.handCount || 0) + n); };
  if (step.type === 'draw') {
    sh.turnSeat = step.seat;
    sh.phase = 'discard';
    bump(1);
    if (step.from === 'stock') sh.stockCount = Math.max(0, (sh.stockCount || 0) - 1);
    else {
      sh.discardHistory = (sh.discardHistory || []).slice(0, -1);
      sh.discardTop = sh.discardHistory.length ? sh.discardHistory[sh.discardHistory.length - 1] : null;
    }
  } else if (step.type === 'discard') {
    sh.turnSeat = step.seat;
    sh.phase = 'discard';
    bump(-1);
    if (step.card) {
      sh.discardHistory = [...(sh.discardHistory || []), step.card].slice(-5);
      sh.discardTop = step.card;
    }
  } else if (step.type === 'close') {
    sh.phase = 'layoff';
    sh.falseClose = null;
    sh.layoff = {
      phase: 'layoff',
      table: step.melds || [],
      owners: (step.melds || []).map(() => step.seat),
      currentSeat: step.seat,
      isYourTurn: false,
      yourRemaining: [],
      closerIndex: step.seat,
    };
  } else if (step.type === 'falseClose') {
    sh.falseClose = { seat: step.seat, name: opp ? opp.name : '', guest: !!(opp && opp.guest), hand: step.hand || [] };
  } else if (step.type === 'lay') {
    if (!sh.layoff) sh.layoff = { phase: 'layoff', table: [], owners: [], currentSeat: step.seat, isYourTurn: false, yourRemaining: [] };
    sh.layoff.table = [...(sh.layoff.table || []), step.cards || []];
    sh.layoff.owners = [...(sh.layoff.owners || []), step.seat];
    sh.layoff.currentSeat = step.seat;
    bump(-((step.cards && step.cards.length) || 0));
  } else if (step.type === 'attach' && sh.layoff && sh.layoff.table) {
    const t = sh.layoff.table[step.meldIndex] || [];
    sh.layoff.table = sh.layoff.table.slice();
    sh.layoff.table[step.meldIndex] = [...t, step.card];
    sh.layoff.currentSeat = step.seat;
    bump(-1);
  } else if ((step.type === 'pass' || step.type === 'ready') && sh.layoff) {
    if (step.nextSeat != null) sh.layoff.currentSeat = step.nextSeat;
  }
}
function watchDelay() {
  const q = state.watchQueue || [];
  const turns = q.filter((s) => s.type === 'draw' || s.type === 'close').length;
  // Fresh steps (the bots that just played) stay at STEP_MS for the whole
  // circuit so every bot draws and discards at the same pace, even with six
  // bots at the table. Only a backlog that arrived >3s late (from a refresh or
  // a missed poll), of more than one turn, catches up at CATCHUP_MS.
  if (turns > 1 && q.some((s) => s.stale)) return CATCHUP_MS;
  return STEP_MS;
}
// Client-only draw watch (Jan 1, 2027). Picks discard vs stock and decides
// travel vs reduced-motion highlight. Hidden stock faces never enter these helpers.
window.__watchDrawFrom = (step) => {
  if (!step || step.type !== 'draw') return null;
  return step.from === 'discard' ? 'discard' : 'stock';
};
window.__watchDrawMotion = (reduced, delay) => {
  if (reduced) return { travelMs: 0, instant: true, travel: false, liftMs: 0 };
  // Draws stay slow enough to read on a phone, including catch-up. A taken
  // discard has to leave the pile, land on the seat, and uncover the card
  // underneath; 120ms catch-up flights were invisible in real games.
  const d = Number(delay);
  const catchup = Number.isFinite(d) && d > 0 && d < 500;
  const travelMs = catchup ? 900 : 900;
  return { travelMs, instant: false, travel: true, liftMs: 180 };
};
window.__watchDrawFaceDown = (step) => window.__watchDrawFrom(step) === 'stock';

const DRAW_HIGHLIGHT_MS = 2000;
function applyDrawFx() {
  const fx = state.drawFx;
  const stock = document.getElementById('stock');
  const discard = document.getElementById('discard');
  const top = document.getElementById('discard-top');
  if (stock) stock.classList.toggle('draw-from', !!(fx && fx.from === 'stock'));
  if (discard) discard.classList.toggle('draw-taken', !!(fx && fx.from === 'discard'));
  // Never hide the real discard face. A stuck draw-lifted class made the
  // card you just threw vanish from the pile (live BOCA, Jan 1).
  if (top) top.classList.remove('draw-lifted');
  document.querySelectorAll('.seat.drew-card').forEach((el) => el.classList.remove('drew-card'));
  const seatNode = fx ? seatEl(fx.seat) : null;
  if (seatNode) seatNode.classList.add('drew-card');
}
function discardUnderTop(shadow) {
  const hist = shadow && Array.isArray(shadow.discardHistory) ? shadow.discardHistory : [];
  return hist.length > 1 ? hist[hist.length - 2] : null;
}
function clearDiscardTakeFx(opts = {}) {
  clearTimeout(state.drawFxFailsafe);
  state.drawFxFailsafe = null;
  if (!state.drawFx) {
    applyDrawFx();
    return;
  }
  if (opts.keepSeat) {
    state.drawFx = { ...state.drawFx, lift: false, showUnder: false, takeActive: false };
  } else {
    state.drawFx = null;
  }
  applyDrawFx();
}
function armDiscardTakeFailsafe(ms) {
  clearTimeout(state.drawFxFailsafe);
  state.drawFxFailsafe = setTimeout(() => {
    state.drawFxFailsafe = null;
    if (state.drawFx && (state.drawFx.takeActive || state.drawFx.showUnder || state.drawFx.lift)) {
      clearDiscardTakeFx({ keepSeat: true });
      if (typeof render === 'function') render();
    }
  }, ms);
}
function beginDrawFx(from, seat, lift) {
  const showUnder = from === 'discard';
  state.drawFx = {
    from,
    seat,
    lift: false,
    showUnder,
    takeActive: showUnder,
    under: showUnder ? discardUnderTop(state.shadow) : undefined,
  };
  applyDrawFx();
  if (showUnder) armDiscardTakeFailsafe(1200);
}
function endDrawFx() {
  const fx = state.drawFx;
  // The take is over: the pile must show the real top again, not stay on the
  // under-card or a hidden face. Seat gold can linger for the highlight.
  state.drawFx = fx ? { ...fx, lift: false, showUnder: false, takeActive: false } : null;
  clearTimeout(state.drawFxFailsafe);
  state.drawFxFailsafe = null;
  applyDrawFx();
  if (!fx) return;
  const hold = state.drawFx;
  setTimeout(() => {
    if (state.drawFx === hold) {
      state.drawFx = null;
      applyDrawFx();
    }
  }, DRAW_HIGHLIGHT_MS);
}
function paintFlyerFace(flyer, fromEl, card) {
  flyer.innerHTML = cardFaceHtml(card);
  const dest = flyer.querySelector('img.sg-face');
  const painted = fromEl && fromEl.querySelector && fromEl.querySelector('img.sg-face');
  if (dest && painted && painted.getAttribute('src') === dest.getAttribute('src')) {
    dest.replaceWith(painted.cloneNode(true));
    const cloned = flyer.querySelector('img.sg-face');
    if (cloned) cloned.classList.add('loaded');
  } else {
    reuseFaceImg(flyer);
  }
  const img = flyer.querySelector('img.sg-face');
  if (img && img.complete && img.naturalWidth > 0) img.classList.add('loaded');
}
function flyCard(fromEl, toEl, card, faceDown, travel, opts = {}) {
  return new Promise((resolve) => {
    if (reducedMotion() || !fromEl || !toEl || !travel) { resolve(); return; }
    const isBack = faceDown || !card;
    const flyer = document.createElement('div');
    flyer.className = 'fly-card' + (isBack ? ' face-down' : ' ' + faceClass(card)) + (opts.gold ? ' gold-lift' : '');
    if (isBack) flyer.innerHTML = '';
    else paintFlyerFace(flyer, fromEl, card);
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    const w = Math.max(46, Math.round(a.width) || 46);
    const h = Math.max(66, Math.round((a.width ? a.width * 1.43 : 66)) || 66);
    const at = (r, lift) => `translate(${Math.round(r.left + r.width / 2 - w / 2)}px, ${Math.round(r.top + r.height / 2 - h / 2 - (lift || 0))}px)`;
    flyer.style.width = w + 'px';
    flyer.style.height = h + 'px';
    flyer.style.setProperty('--face-w', w + 'px');
    flyer.style.transform = at(a);
    document.body.appendChild(flyer);
    // Force the start pose to paint before the destination transform, otherwise
    // the card jumps to the seat and the pile it left is unreadable.
    void flyer.getBoundingClientRect();
    const liftMs = Math.max(0, Number(opts.liftMs) || 0);
    const startFlight = () => {
      flyer.style.transition = `transform ${travel}ms ease-in-out, opacity ${travel}ms ease-in-out`;
      flyer.style.transform = at(b);
      setTimeout(() => { flyer.remove(); resolve(); }, travel);
    };
    const afterLift = () => {
      if (!liftMs) { requestAnimationFrame(startFlight); return; }
      flyer.style.transition = `transform ${liftMs}ms ease-out`;
      flyer.style.transform = at(a, 22);
      setTimeout(() => requestAnimationFrame(startFlight), liftMs);
    };
    const img = flyer.querySelector('img.sg-face');
    if (img && !(img.complete && img.naturalWidth > 0) && typeof img.decode === 'function') {
      Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 140))]).then(afterLift, afterLift);
    } else {
      requestAnimationFrame(afterLift);
    }
  });
}
function seatEl(seat) {
  const opp = document.querySelector(`#opponents .seat[data-seat="${seat}"]`);
  if (opp) return opp;
  if (mySeat() === seat) return document.getElementById('me-seat');
  return null;
}
async function playWatch() {
  if (state.watchPlaying) return;
  state.watchPlaying = true;
  window.__watchMarks = window.__watchMarks || [];
  let finished = false;
  try {
    while (state.watchPlaying && state.shadow && state.watchQueue && state.watchQueue.length) {
      // A new deal's shuffle plays first; the bots' opening moves wait for it.
      if (state.shuffleGate) { await state.shuffleGate; continue; }
      const delay = watchDelay();
      const step = state.watchQueue.shift();
      if (!state.seenSteps) state.seenSteps = new Set();
      state.seenSteps.add(step.seq);
      const spectator = !!(state.view && state.view.spectator);
      const mine = !spectator && mySeat() === step.seat;
      window.__watchMarks.push({ seq: step.seq, type: step.type, seat: step.seat, t: Date.now() });
      // Your own draw and discard are already on your screen. Apply them with
      // no travel and no wait, then keep going. Spectators watch every seat.
      const snd = window.ChinchonSound ? window.ChinchonSound.soundForStep(step) : null;
      if (mine && step.type !== 'falseClose' && step.type !== 'lay' && step.type !== 'attach') {
        playSound(snd);
        // Your own discard must land on the visible pile. A leftover take
        // highlight from the previous draw must not keep showing the under-card.
        if (step.type === 'discard' || step.type === 'draw') clearDiscardTakeFx();
        applyWatchStep(state.shadow, step);
        saveStepCursor(step.seq);
        render();
        // Leave your discard on the pile long enough to read before the next
        // seat's take animation starts. Otherwise the throw looks like it vanished.
        if (step.type === 'discard' && !reducedMotion()) {
          await new Promise((r) => setTimeout(r, 420));
        }
        continue;
      }
      state.shadow.turnSeat = step.seat;
      if (step.type === 'draw') state.shadow.phase = 'draw';
      render();
      const travel = reducedMotion() ? 0 : Math.round(delay * 0.55);
      const drawMotion = window.__watchDrawMotion(reducedMotion(), delay);
      if (step.type === 'close') {
        // Closing marker (Nov 3, 2026): the seat shows "Closing…" for a beat
        // before its melds land, the same badge a human closer gets live.
        state.shadow.closingSeat = step.seat;
        render();
        await new Promise((r) => setTimeout(r, reducedMotion() ? 300 : Math.max(700, delay)));
        if (!state.watchPlaying || !state.shadow) break;
        state.shadow.closingSeat = null;
      }
      if (step.type === 'draw') {
        const fromKind = window.__watchDrawFrom(step);
        const pile = fromKind === 'discard' ? $('discard') : $('stock');
        const from = fromKind === 'discard'
          ? ($('discard-top') || pile)
          : ((pile && pile.querySelector('.card-back.top')) || pile);
        const faceDown = window.__watchDrawFaceDown(step);
        const taken = fromKind === 'discard' ? (step.card || (state.shadow && state.shadow.discardTop) || null) : null;
        playSound(snd); // the card leaves the pile
        beginDrawFx(fromKind, step.seat, fromKind === 'discard' && drawMotion.travel);
        if (fromKind === 'discard') {
          armDiscardTakeFailsafe((drawMotion.travelMs || 0) + (drawMotion.liftMs || 0) + 100);
          render(); // uncover the card under the taken discard
        }
        try {
          await flyCard(from, seatEl(step.seat), faceDown ? null : taken, faceDown, drawMotion.travelMs, { gold: fromKind === 'discard', liftMs: drawMotion.liftMs });
        } finally {
          endDrawFx();
        }
      } else if (step.type === 'discard') {
        await flyCard(seatEl(step.seat), $('discard'), step.card, false, travel);
      }
      if (!state.watchPlaying || !state.shadow) break;
      if (step.type !== 'draw') playSound(snd); // the card lands / the melds hit the felt
      applyWatchStep(state.shadow, step);
      saveStepCursor(step.seq);
      render();
      const used = step.type === 'draw' ? (drawMotion.travelMs + (drawMotion.liftMs || 0)) : travel;
      const left = delay - used;
      if (left > 0) await new Promise((r) => setTimeout(r, left));
    }
    finished = state.watchPlaying;
  } finally {
    if (finished) {
      state.watchQueue = [];
      state.shadow = null;
      state.watchPlaying = false;
      render();
      maybeArmTurnClock();
    } else {
      state.watchPlaying = false;
      clearDiscardTakeFx();
    }
  }
}
function ingestSteps(v) {
  const known = stepCursor();
  if (v.snap || known == null) {
    state.watchQueue = [];
    state.shadow = null;
    state.watchPlaying = false;
    clearDiscardTakeFx();
    saveStepCursor(v.stepSeq || 0);
    return;
  }
  const cur = state.stepCursor != null ? state.stepCursor : known;
  const queued = new Set((state.watchQueue || []).map((s) => s.seq));
  const seen = state.seenSteps || new Set();
  const fresh = (v.steps || []).filter((s) => s.seq > cur && !queued.has(s.seq) && !seen.has(s.seq));
  if (!fresh.length) return;
  if (!state.shadow) state.shadow = cloneTable(state.shownTable || v);
  const now = Date.now();
  state.watchQueue = state.watchQueue || [];
  state.watchQueue.push(...fresh.map((s) => ({ ...s, stale: s.t != null && (now - s.t) > 3000 })));
  if (!state.watchPlaying) playWatch();
}

// Real input since the last poll (Nov 3, 2026). The server keeps a table alive
// only while someone actually taps or types; a tab left open on an abandoned
// game just polls, and the sweeper may now clear it. One flag per poller.
const inputSeen = { game: false, lobby: false };
if (typeof window !== 'undefined' && window.addEventListener) {
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(ev, () => { inputSeen.game = true; inputSeen.lobby = true; }, { passive: true, capture: true });
  }
}
function actQ(which) {
  if (!inputSeen[which]) return '';
  inputSeen[which] = false;
  return '&act=1';
}

// A tab loaded before a redeploy keeps running old code. When the server's
// build id differs from the one this page loaded with, reload once; the
// saved seat brings the player straight back into the same hand.
const PAGE_BUILD = (() => {
  const el = document.querySelector('script[src*="app.js?v="]');
  const m = el && el.getAttribute('src').match(/[?&]v=([^&]+)/);
  return m ? m[1] : null;
})();
function staleBuild(build) {
  if (!build || !PAGE_BUILD || build === PAGE_BUILD) return false;
  try {
    if (sessionStorage.getItem('chinchon-reloaded-for') === build) return false;
    sessionStorage.setItem('chinchon-reloaded-for', build);
  } catch { return false; }
  location.reload();
  return true;
}

async function poll() {
  // If we've already left the room (code cleared), don't fetch or redirect.
  // A poll in-flight when Leave was clicked must not call goToLobby().
  if (!state.code) return;
  const since = stepCursor();
  const sinceQ = since == null ? '' : `&since=${encodeURIComponent(since)}`;
  const clockReadyQ = turnClockClientReady(state.view) ? '&clockReady=1' : '';
  const res = await fetch(`/api/state?code=${state.code}&seat=${state.seatId}${sinceQ}${actQ('game')}${clockReadyQ}`).then((r) => r.json());
  // If this seat is no longer in the room (kicked, or left), drop back to lobby.
  // Match on the player id the server returns in scoreboard entries — not on
  // p.seat, which the server never sends (the old code assumed it did).
  if (staleBuild(res.build)) return;
  if (res.error === 'account-suspended') { suspendedOut(res); return; }
  if (res.hostLeft || res.gone) { noteHostLeftClosed(res); goToLobby(); return; }
  if (res.error || (!res.spectator && res.scoreboard && !res.scoreboard.some((p) => p.id === state.seatId))) {
    goToLobby();
    return;
  }
  // Session-token rotation: if the server returned a different token for this seat,
  // another device reclaimed it — hard-disconnect this client.
  // First poll after create/join has no local token yet — adopt it, don't displace
  // (that hid #game and left a black screen when the countdown expired).
  // The stored token must belong to THIS seat: a token left over from a match
  // you already left would otherwise look like a takeover and "displace" you
  // from your next game the moment it starts.
  if (state.sessionSeat !== state.seatId) { state.sessionToken = null; state.sessionSeat = state.seatId; }
  if (res.sessionToken && res.sessionToken !== state.sessionToken) {
    if (!state.sessionToken) {
      state.sessionToken = res.sessionToken;
      persistSeat(state.code, state.seatId, res.sessionToken); // for a crash rejoin
    } else {
      showDisplaced();
      return;
    }
  }
  const prevView = state.view;
  state.view = res;
  // A fresh server view always restores the real discard face. A take still
  // in flight may show the card underneath until that flight ends.
  if (!state.watchPlaying) clearDiscardTakeFx();
  if (res.goldenCrownAccountId !== undefined || res.silverBadgeAccountId !== undefined) notePodium(res);
  if (res.hispaniaBack) state.hispaniaBack = res.hispaniaBack;
  else if (res.cardDeck !== 'hispania') state.hispaniaBack = null;
  if (res.shuffledPlay) applyShuffledLook({ deck: res.cardDeck, back: shuffledLook && shuffledLook.back, table: 'red-hot', redHot: true, botDifficulty: res.botDifficulty, hispaniaBack: res.hispaniaBack });
  else applyHispaniaTableBack();
  const firstDeal = !!state.freshDeal && (!prevView || !prevView.started);
  if (firstDeal) state.freshDeal = false;
  if (window.ChinchonSound && window.ChinchonSound.shouldShuffle(prevView, res, { firstDeal })) {
    state.shownTable = null;
    state.shadow = null;
    state.watchQueue = [];
    state.watchPlaying = false;
    clearDiscardTakeFx();
    playShuffle();
  }
  playBeatFor(prevView, res);
  playTimeUpChime(prevView, res);
  if (window.ChinchonSound && window.ChinchonSound.syncRedHotWait) window.ChinchonSound.syncRedHotWait(res);
  ingestSteps(res);
  render();
  maybeArmTurnClock();
  showBackNotices(res);
  showFalseCloseToast(res);
}

// Dannel's beats (Dec 14, 2026): a chin as a table's first hand is dealt,
// a game over when someone goes above 101. Since Dec 15 a chin plays at
// every shuffle; each hand's chin plays once per tab (sessionStorage), so a
// refresh mid-hand does not replay it; a rematch plays a new one. A close
// plays when someone closes a hand, unless that close also ends the match.
function playBeatFor(prev, v) {
  const S = window.ChinchonSound;
  if (!S || !S.beatForView) return;
  const kind = S.beatForView(prev, v);
  const key = 'chinchon-chin-' + (v && v.code);
  let seen = null;
  try { seen = sessionStorage.getItem(key); } catch (_) { /* private mode */ }
  if (v && v.gameOver) { try { sessionStorage.removeItem(key); } catch (_) { /* private mode */ } }
  if (kind === 'chin') {
    const hand = String((v.roundHistory || []).length);
    if (seen === hand) return;
    try { sessionStorage.setItem(key, hand); } catch (_) { /* private mode */ }
  }
  if (kind) S.playBeat(kind);
}

// "NAME is back" (Nov 29, 2026, Dannel): the server keeps each return for a
// few seconds; every client shows each one once, as a toast floating on the
// felt (absolute, so nothing moves). Your own return is not announced to you.
const BACK_TOAST_MS = 3500;
function showFalseCloseToast(v) {
  const fc = v && v.falseClose;
  if (!fc) { state.falseCloseToastKey = ''; return; }
  const key = (state.code || '') + '|' + fc.seat + '|' + (fc.hand || []).map((c) => c.id).join(',');
  if (state.falseCloseToastKey === key) return;
  state.falseCloseToastKey = key;
  const table = document.getElementById('table');
  if (!table) return;
  let el = document.getElementById('false-close-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'false-close-toast';
    el.className = 'back-toast';
    el.setAttribute('role', 'status');
    table.appendChild(el);
  }
  el.textContent = t('falseCloseToast').replace('{name}', dn(fc));
  el.classList.add('show');
  clearTimeout(state.falseCloseToastTimer);
  state.falseCloseToastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

function showBackNotices(v) {
  const list = (v && v.backNotices) || [];
  if (state.backSeenCode !== state.code) { state.backSeenCode = state.code; state.backSeen = new Set(); }
  const fresh = list.filter((n) => !state.backSeen.has(n.seq));
  fresh.forEach((n) => state.backSeen.add(n.seq));
  const mine = (v.opponents || []).find((o) => o.isYou);
  const shown = fresh.filter((n) => !mine || n.seat !== mine.seat);
  if (!shown.length) return;
  const table = document.getElementById('table');
  if (!table) return;
  let el = document.getElementById('back-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'back-toast';
    el.className = 'back-toast';
    el.setAttribute('role', 'status');
    table.appendChild(el);
  }
  el.textContent = shown.map((n) => t(n.kind === 'standin' ? 'playerStandIn' : 'playerBack').replace('{name}', dn(n))).join(' · ');
  el.classList.add('show');
  clearTimeout(state.backToastTimer);
  state.backToastTimer = setTimeout(() => el.classList.remove('show'), BACK_TOAST_MS);
}

// ---- Sounds and the between-round shuffle (Nov 23, 2026, Dannel) ----
// public/sound.js synthesises every sound (no audio files). Each watched-turn
// step sounds once, as it is dequeued in playWatch, for your own moves and
// everyone else's alike. A snap (fresh tab, reconnect, too far behind) plays
// nothing, so nothing double-fires or replays a burst of old sounds.
function playSound(name) {
  if (name && window.ChinchonSound) window.ChinchonSound.play(name);
}
function timeUpSeenKey() { return 'chinchon-timeup:' + (state.code || ''); }
function playTimeUpChime(prev, next) {
  const S = window.ChinchonSound;
  if (!S || !S.shouldTimeUpChime) return;
  let seen = null;
  try { seen = sessionStorage.getItem(timeUpSeenKey()); } catch (_) { /* private mode */ }
  const snap = !prev || !!(next && next.snap);
  const my = next && next.opponents && next.opponents.find((o) => o.isYou);
  if (!S.shouldTimeUpChime(prev, next, { snap, mySeat: my ? my.seat : mySeat(), seenKey: seen })) {
    if (next && next.lastTurnTimeout && next.lastTurnTimeout.key) {
      try { sessionStorage.setItem(timeUpSeenKey(), next.lastTurnTimeout.key); } catch (_) { /* private mode */ }
    }
    return;
  }
  try { sessionStorage.setItem(timeUpSeenKey(), next.lastTurnTimeout.key); } catch (_) { /* private mode */ }
  playSound('timeup');
}
const SHUFFLE_MS = 1500;
// A new deal: the cards gather into a deck, split in two, riffle together,
// spring into a bridge, square up and deal out to the seats. Purely visual:
// pointer-events none, transform/opacity only, and the round itself is
// already live on the server (your controls follow it as always). The
// bots' opening replay waits for it (state.shuffleGate).
function playShuffle() {
  playSound('shuffle');
  const table = $('table');
  if (!table || !table.getBoundingClientRect || (document.hidden)) return;
  const reduced = reducedMotion();
  const ms = reduced ? 300 : SHUFFLE_MS;
  state.shuffleGate = new Promise((r) => setTimeout(r, ms)).then(() => { state.shuffleGate = null; maybeArmTurnClock(); });
  if (reduced) return; // no motion: the sound alone marks the new deal
  const old = document.getElementById('shuffle-fx');
  if (old) old.remove();
  const fx = document.createElement('div');
  fx.id = 'shuffle-fx';
  fx.className = 'shuffle-fx';
  fx.setAttribute('aria-hidden', 'true');
  if (typeof fx.animate !== 'function') return; // no Web Animations: sound only
  // Shuffle first, then deal (Dannel, Nov 27): the new hands stay hidden
  // while the deck is shuffled and only appear as the cards are dealt out.
  table.classList.add('dealing');
  const game = $('game');
  if (game) game.classList.add('dealing');
  state.shuffleGate.then(() => {
    table.classList.remove('dealing');
    if (game) game.classList.remove('dealing');
    onceAnimate($('hand'), 'deal-anim');
  });
  const tr = table.getBoundingClientRect();
  const cx = tr.width / 2;
  const cy = tr.height / 2;
  // Where the deal goes: each seat on the rim, you included.
  const seats = [...document.querySelectorAll('#opponents .seat, #me-seat')]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width)
    .map((r) => [r.left + r.width / 2 - tr.left - cx, r.top + r.height / 2 - tr.top - cy]);
  if (!seats.length) seats.push([0, tr.height / 2]);
  const N = 12;
  const anims = [];
  const at = (x, y, r, s) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(r || 0).toFixed(1)}deg)${s ? ` scale(${s})` : ''}`;
  for (let k = 0; k < N; k++) {
    const c = document.createElement('div');
    c.className = 'shuffle-card';
    fx.appendChild(c);
    const side = k % 2 ? 1 : -1; // which half after the cut
    const h = Math.floor(k / 2); // height within its half
    const lift = -k * 0.6;
    const ang = (k / N) * Math.PI * 2;
    const sx = Math.cos(ang) * cx * 0.55;
    const sy = Math.sin(ang) * cy * 0.45;
    const drop = 0.30 + 0.30 * (k / N); // the riffle: alternating halves fall in turn
    const deal = 0.80 + 0.14 * (k / N);
    const [dx, dy] = seats[k % seats.length];
    c.style.left = (cx - 23) + 'px';
    c.style.top = (cy - 33) + 'px';
    c.style.zIndex = String(k);
    anims.push(c.animate([
      { offset: 0, transform: at(sx, sy, (k * 47) % 60 - 30), opacity: 0 },
      { offset: 0.06, transform: at(sx, sy, (k * 47) % 60 - 30), opacity: 1 },
      { offset: 0.2, transform: at(0, lift, 0), opacity: 1, easing: 'ease-out' },
      { offset: 0.28, transform: at(side * 34, -h * 0.8, side * -7), opacity: 1 },
      { offset: drop, transform: at(side * 34, -h * 0.8, side * -7), opacity: 1, easing: 'ease-in' },
      { offset: drop + 0.04, transform: at(side * 3, lift, 0), opacity: 1 },
      { offset: 0.64, transform: at(0, lift, 0), opacity: 1, easing: 'ease-out' },
      { offset: 0.70, transform: at(0, lift - 10 - Math.sin((k / N) * Math.PI) * 8, 0, 1.03), opacity: 1, easing: 'ease-in' },
      { offset: 0.76, transform: at(0, lift, 0), opacity: 1 },
      { offset: deal, transform: at(0, lift, 0), opacity: 1, easing: 'ease-in' },
      { offset: 1, transform: at(dx * 0.85, dy * 0.85, (k * 31) % 40 - 20, 0.7), opacity: 0 },
    ], { duration: SHUFFLE_MS, fill: 'both' }));
  }
  table.appendChild(fx);
  // Gone the moment the last card is dealt (or after a safety timeout).
  const done = () => fx.remove();
  Promise.all(anims.map((a) => a.finished)).then(done, done);
  setTimeout(done, SHUFFLE_MS * 4);
}
// Card backs (Dannel, Dec 8, 2026; shop Dec 11, 2026): Dos esquinas, Negro
// and Rosa are free for everyone; Horizonte Glow is bought with coins. The
// toggle steps through the backs this player may use: free ones, plus owned
// ones when signed in (all for a full-access account). Signed-in choices are
// saved on the server (/api/shop/equip); guests keep a per-device choice,
// free backs only. Only a body class changes.
const BACK_KEY = 'chinchon-card-back';
const TABLE_KEY = 'chinchon-table';
const BACK_CLASS = { horizonte: 'back-alt', negro: 'back-negro', rosa: 'back-rosa' };
function fullAccess() { return !!(state.account && state.account.fullAccess); }
// R59: an active Premier Pass opens every deck, back and table.
function passActive() { return !!(state.account && state.coins && state.coins.pass && state.coins.pass.active); }
function allLooksOpen() { return fullAccess() || passActive(); }
function ownedItems() { return state.account && state.coins && Array.isArray(state.coins.owned) ? state.coins.owned : []; }
function openBacks() { return window.ChinchonShop.unlockedCardBacks(ownedItems(), allLooksOpen()); }
function savedBack() {
  const eq = state.account && state.coins && state.coins.equipped;
  if (eq && eq.back) return eq.back;
  try { return localStorage.getItem(BACK_KEY) || 'dos-esquinas'; } catch (_) { return 'dos-esquinas'; }
}
function applyCardBack(saved) {
  const id = window.ChinchonShop.resolveCardBack(saved, openBacks());
  document.body.classList.toggle('back-alt', id === 'horizonte');
  document.body.classList.toggle('back-negro', id === 'negro');
  document.body.classList.toggle('back-rosa', id === 'rosa');
  applyHispaniaTableBack();
}
const HISPANIA_BACK_OK = {
  andalucia: 1, aragon: 1, asturias: 1, canarias: 1, cantabria: 1,
  'castilla-la-mancha': 1, 'castilla-y-leon': 1, cataluna: 1, ceuta: 1,
  'comunidad-valenciana': 1, extremadura: 1, galicia: 1, 'islas-baleares': 1,
  'la-rioja': 1, llivia: 1, madrid: 1, melilla: 1, murcia: 1, navarra: 1, 'pais-vasco': 1,
};
function hispaniaBackSrc(slug) {
  // Dec 23, 2026: regional flags are rotated and cropped to fill the card.
  return HISPANIA_BACK_OK[slug] ? '/decks/hispania/backs/' + slug + '.webp?v=20261223' : '';
}
function activeHispaniaBack() {
  const view = typeof state !== 'undefined' ? state.view : null;
  const deck = (view && view.cardDeck) || (typeof state !== 'undefined' && state.cardDeck) || '';
  const slug = (view && view.hispaniaBack) || (typeof state !== 'undefined' && state.hispaniaBack) || '';
  if (deck === 'hispania' && HISPANIA_BACK_OK[slug]) return slug;
  return '';
}
function applyHispaniaTableBack() {
  const slug = activeHispaniaBack();
  const src = hispaniaBackSrc(slug);
  if (src) {
    document.body.style.setProperty('--card-back', 'url("' + src + '")');
    document.body.classList.add('back-hispania');
    return;
  }
  document.body.style.removeProperty('--card-back');
  document.body.classList.remove('back-hispania');
}
// Table skin (Dec 11, 2026): blue felt is free; green felt is a shop item.
// Each player sees their own table skin.
function savedTable() {
  const eq = state.account && state.coins && state.coins.equipped;
  if (eq && eq.table) return eq.table;
  try { return localStorage.getItem(TABLE_KEY) || 'blue'; } catch (_) { return 'blue'; }
}
let shuffledLook = null;
function applyTable(saved) {
  if (shuffledLook && shuffledLook.redHot) {
    document.body.classList.add('table-red-hot');
    document.body.classList.remove('table-green-felt', 'table-rainbow-felt', 'table-oro-felt');
    return;
  }
  document.body.classList.remove('table-red-hot');
  const open = window.ChinchonShop.openItems('table', ownedItems(), allLooksOpen());
  const id = window.ChinchonShop.resolveTable(saved, open);
  document.body.classList.toggle('table-green-felt', id === 'green-felt');
  document.body.classList.toggle('table-rainbow-felt', id === 'rainbow-felt');
  document.body.classList.toggle('table-oro-felt', id === 'oro-felt');
}
// Save a choice: on the server when signed in (it checks ownership), and on
// this device as the guest fallback (free items only).
function equipItem(kind, id) {
  const it = window.ChinchonShop.item(id);
  if (!it || it.kind !== kind) return Promise.resolve(false);
  // Guests keep free choices on this device (owned ones live on the account).
  if (it.price === 0 || state.account) {
    try {
      if (kind === 'back') localStorage.setItem(BACK_KEY, id);
      else if (kind === 'table') localStorage.setItem(TABLE_KEY, id);
    } catch (_) { /* private mode */ }
  }
  if (state.coins && state.coins.equipped) state.coins.equipped[kind] = id;
  if (!state.account || !(state.coins && state.coins.enabled)) return Promise.resolve(true);
  return postJson('/api/shop/equip', { kind, item: id }).then((r) => r.json()).then((res) => {
    if (res && res.ok && state.coins) state.coins.equipped = res.equipped;
    return !!(res && res.ok);
  }).catch(() => false);
}
applyCardBack(savedBack());
applyTable(savedTable());
// Dec 14, 2026 (Dannel): the card-back button next to the sound button on the
// table is gone; backs are chosen in the shop only.
// Mute toggle in the game header (remembered in localStorage by sound.js).
function renderSoundToggle() {
  applyCardBack(shuffledLook && shuffledLook.back ? shuffledLook.back : savedBack());
  if (shuffledLook && shuffledLook.redHot) {
    document.body.classList.add('table-red-hot');
    document.body.classList.remove('table-green-felt', 'table-rainbow-felt', 'table-oro-felt');
  } else {
    applyTable(savedTable());
  }
  const b = $('btn-sound');
  if (!b || !window.ChinchonSound) return;
  const muted = window.ChinchonSound.isMuted();
  b.textContent = muted ? '🔇' : '🔊';
  b.setAttribute('aria-pressed', muted ? 'true' : 'false');
  const label = t(muted ? 'soundOff' : 'soundOn');
  b.setAttribute('aria-label', label);
  b.title = label;
  renderAmbienceToggle();
  if (window.ChinchonSound.ambSync) window.ChinchonSound.ambSync();
}
$('btn-sound').addEventListener('click', () => {
  if (!window.ChinchonSound) return;
  window.ChinchonSound.setMuted(!window.ChinchonSound.isMuted());
  if (window.ChinchonSound.isMuted()) snapShuffledReveal();
  renderSoundToggle();
  playSound('tap');
});

// Card-room background (Dec 16, 2026, Dannel's GarageBand loop): plays at a
// table once the game has started, after the hand's intro chin, until the game
// ends. Its own on/off button sits next to the sound button (remembered).
function renderAmbienceToggle() {
  const b = $('btn-ambience');
  if (!b || !window.ChinchonSound) return;
  const off = window.ChinchonSound.isAmbienceOff();
  b.classList.toggle('off', off);
  b.setAttribute('aria-pressed', off ? 'false' : 'true');
  const label = t(off ? 'ambienceOff' : 'ambienceOn');
  b.setAttribute('aria-label', label);
  b.title = label;
}
if ($('btn-ambience')) $('btn-ambience').addEventListener('click', () => {
  if (!window.ChinchonSound) return;
  window.ChinchonSound.setAmbienceOff(!window.ChinchonSound.isAmbienceOff());
  renderAmbienceToggle();
  playSound('tap');
});
if (window.ChinchonSound && window.ChinchonSound.setAmbienceWanted) {
  // 'hand' while a round is played; 'wait' in an ordinary (not Red Hot) waiting room (Dec 29, 2026).
  window.ChinchonSound.setAmbienceWanted(() => {
    const v = state.view;
    if (!v || !state.code) return false;
    if (v.started) return (!v.gameOver && !v.roundEnd) ? 'hand' : false;
    return v.shuffledPlay ? false : 'wait';
  });
}

// Visual deck. 'classic' is the original rank + suit-emblem cards. 'stained-glass'
// swaps every face (hand, discard, tray, melds, reveal, the card in flight) for
// the WebP set under /decks/stained-glass/. Faces are requested only after a
// room's state says it uses that deck. The stock and the opponents' fans stay
// on the shared card-back photo: this set has no back, and the wild is the
// 1 de Oros (01-oros), not a separate joker.
const SG_SUIT_FILE = { Oros: 'oros', Copas: 'copas', Espadas: 'espadas', Bastos: 'bastos' };
const SG_RANK_OK = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 10: 1, 11: 1, 12: 1 };
// Art decks share the same file names; only the folder changes.
const ART_DECKS = { 'stained-glass': 1, hispania: 1, americana: 1 };
const DEFAULT_CARD_DECK = 'stained-glass';
function artDeckOf(deck) { return ART_DECKS[deck] ? deck : (deck === 'classic' ? 'classic' : DEFAULT_CARD_DECK); }
function artDeckDir() {
  return typeof state !== 'undefined' && ART_DECKS[state.cardDeck] ? state.cardDeck : 'stained-glass';
}
const artDecksWarmed = {};

function noteCardDeck(deck) {
  // Room deck only. Do not consult the viewer's unlocks: every player at the
  // table renders the host's chosen deck, even if they have not unlocked it.
  // Chin-Poquer always renders the Classic/Doce faces, even if another deck is equipped.
  if (state.view && state.view.gameMode === 'poker') deck = 'classic';
  state.cardDeck = deck === 'classic' ? 'classic' : (ART_DECKS[deck] ? deck : DEFAULT_CARD_DECK);
  const game = document.getElementById('game');
  if (game) game.classList.toggle('deck-stained', state.cardDeck !== 'classic');
  if (state.cardDeck !== 'classic') warmStainedGlass();
  applyHispaniaTableBack();
}
function usingStainedGlass() {
  return !!(state.cardDeck && ART_DECKS[state.cardDeck]);
}
function stainedGlassSrc(card) {
  const suit = card && SG_SUIT_FILE[card.suit];
  const rank = card && card.rank;
  if (!suit || !SG_RANK_OK[rank]) return '';
  const nn = rank < 10 ? '0' + rank : String(rank);
  // Hispania: 01-oros.webp (the Spanish flag) is both the 1 de Oros and the wild/joker.
  // Dec 24, 2026: Hispania faces carry suit-coloured corner numbers; bump the query
  // so returning players fetch the numbered art.
  const dir = artDeckDir();
  const bust = dir === 'hispania' ? '?v=20261223c' : '';
  return '/decks/' + dir + '/' + nn + '-' + suit + '.webp' + bust;
}
function warmStainedGlass() {
  const dir = artDeckDir();
  if (artDecksWarmed[dir] || typeof Image === 'undefined') return;
  artDecksWarmed[dir] = true;
  for (const suit of Object.keys(SG_SUIT_FILE)) {
    for (const rank of [1, 2, 3, 4, 5, 6, 7, 10, 11, 12]) {
      const img = new Image();
      img.decoding = 'async';
      const src = stainedGlassSrc({ suit, rank });
      img.onload = () => { if (typeof sgLoaded !== 'undefined') sgLoaded.add(src); };
      img.src = src;
    }
  }
}
// Card art already fetched once. Hands redraw on every table update, so a
// face whose art is known renders as loaded straight away and never flashes
// the shimmer (Dannel, Dec 31: "cards at times now go blank").
const sgLoaded = new Set();
// Dec 31, 2026 (Dannel): no blank cream cards while art loads. Each face
// shimmers until its image arrives, and the default deck is fetched at idle
// on page load so the tutorial, shop and first game already have it.
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('load', (e) => {
    const img = e.target;
    if (img && img.classList && img.classList.contains('sg-face')) {
      img.classList.add('loaded');
      sgLoaded.add(img.getAttribute('src'));
    }
  }, true);
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img && img.classList && img.classList.contains('sg-face')) img.classList.add('loaded');
  }, true);
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('load', () => {
      const go = () => { try { warmStainedGlass(); } catch (_) {} };
      if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 3000 });
      else setTimeout(go, 800);
    });
  }
}
const DECK_PREF_KEY = 'chinchonDeck';
const DEFAULT_UNLOCKED_DECKS = ['stained-glass', 'classic'];
function noteUnlockedDecks(list) {
  const next = Array.isArray(list) ? list : DEFAULT_UNLOCKED_DECKS;
  state.unlockedDecks = next.filter((d) => d === 'classic' || ART_DECKS[d]);
  if (!state.unlockedDecks.includes('classic')) state.unlockedDecks.push('classic');
  if (!state.unlockedDecks.includes('stained-glass')) state.unlockedDecks.unshift('stained-glass');
}
function viewerUnlockedDecks() {
  return Array.isArray(state.unlockedDecks) && state.unlockedDecks.length
    ? state.unlockedDecks
    : DEFAULT_UNLOCKED_DECKS;
}
function deckIsUnlocked(deck) {
  return viewerUnlockedDecks().includes(artDeckOf(deck));
}
function deckNameOf(deck) {
  if (deck === 'stained-glass') return t('deckStained');
  if (deck === 'hispania') return t('deckHispania');
  if (deck === 'americana') return t('deckAmericana');
  if (deck === 'classic') return t('deckClassic');
  return t('deckStained');
}
function rememberedCardDeck() {
  try {
    const saved = localStorage.getItem(DECK_PREF_KEY);
    if (saved === 'classic' || ART_DECKS[saved]) return saved;
    return DEFAULT_CARD_DECK;
  } catch { return DEFAULT_CARD_DECK; }
}
// Dec 11, 2026: the shop is the only place to choose a deck. The solo screen
// and the waiting room show the current deck and an "Open shop" button.
// applyDeckChoice validates a deck (a deck you do not own falls back to
// Stained Glass), optionally remembers it on this device, and refreshes the lines.
function applyDeckChoice(deck, save) {
  let value = artDeckOf(deck);
  if (!deckIsUnlocked(value)) value = DEFAULT_CARD_DECK;
  if (save) {
    try { localStorage.setItem(DECK_PREF_KEY, value); } catch { /* private mode */ }
  }
  state.soloDeck = value;
  updateDeckLines();
  return value;
}
// The deck for the next solo game: the one saved on the account, else the one
// remembered on this device.
function currentDeckPref() {
  const eq = state.account && state.coins && state.coins.equipped;
  return (eq && eq.deck) || rememberedCardDeck();
}
function updateDeckLines() {
  const solo = document.getElementById('solo-deck-name');
  if (solo) solo.textContent = deckNameOf(state.soloDeck || DEFAULT_CARD_DECK);
  const room = document.getElementById('room-deck-name');
  const shown = artDeckOf(state.roomDeckShown || state.cardDeck || DEFAULT_CARD_DECK);
  if (room) room.textContent = deckNameOf(shown);
  // Dec 16, 2026 (Dannel): the host picks the deck on the Create room screen,
  // from decks they already own (moved from the waiting room, which now only
  // shows it). Owned decks only: no prices, no buying.
  const owned = viewerUnlockedDecks();
  const canPick = owned.length > 1;
  const soloLine = document.getElementById('deck-picker-solo');
  if (soloLine) soloLine.classList.toggle('hidden', canPick);
  const key = owned.join(',') + '|' + lang;
  for (const [rowId, pickId] of [['create-deck-row', 'create-deck-select'], ['solo-deck-row', 'solo-deck-select']]) {
    const row = document.getElementById(rowId);
    const pick = document.getElementById(pickId);
    if (!row || !pick) continue;
    row.classList.toggle('hidden', !canPick);
    if (!canPick) continue;
    pick.setAttribute('aria-label', t('deckLabel'));
    if (pick.dataset.key !== key) {
      const keep = pick.value;
      pick.replaceChildren(...owned.map((d) => { const o = document.createElement('option'); o.value = d; o.textContent = deckNameOf(d); return o; }));
      pick.dataset.key = key;
      const pref = artDeckOf(keep || currentDeckPref());
      pick.value = owned.includes(pref) ? pref : DEFAULT_CARD_DECK;
    }
  }
  if (typeof renderPokerDeckLock === 'function') renderPokerDeckLock();
}
// The deck the host chose for a new room (only an owned one; else Stained Glass).
function createDeckChoice() {
  const pick = document.getElementById('create-deck-select');
  const row = document.getElementById('create-deck-row');
  const deck = pick && row && !row.classList.contains('hidden') ? pick.value : (currentDeckPref() || DEFAULT_CARD_DECK);
  return deckIsUnlocked(deck) ? deck : DEFAULT_CARD_DECK;
}
document.getElementById('create-deck-select')?.addEventListener('change', () => playSound('tap'));
function soloDeckChoice() {
  const pick = document.getElementById('solo-deck-select');
  const row = document.getElementById('solo-deck-row');
  const deck = pick && row && !row.classList.contains('hidden') ? pick.value : currentDeckPref();
  return deckIsUnlocked(deck) ? deck : DEFAULT_CARD_DECK;
}
document.getElementById('solo-deck-select')?.addEventListener('change', (e) => {
  playSound('tap');
  applyDeckChoice(e.target.value, true);
});
function renderRoomDeck(res) {
  if (Array.isArray(res && res.unlockedDecks)) noteUnlockedDecks(res.unlockedDecks);
  const deck = artDeckOf(res && res.cardDeck);
  const isHost = !!(res && res.isHost);
  state.hostPicksDeck = isHost;
  state.roomDeckShown = deck;
  updateDeckLines();
}
applyDeckChoice(rememberedCardDeck(), false);
function faceClass(card) {
  const suit = String((card && card.suit) || '').toLowerCase();
  const wild = !!(window.__isWild && window.__isWild(card));
  const sg = usingStainedGlass() && stainedGlassSrc(card) ? ' sg' : '';
  return suit + (wild ? ' has-wild' : '') + sg;
}
// compact: the small felt / tray markup (tc-rank), which the classic CSS sizes
// differently from a full hand card. mark: the ★ badge on the wild, photo decks
// only (classic faces show the wild with the brand mark instead, Dec 8, 2026).
function cardFaceHtml(card, { mark = false, compact = false } = {}) {
  const wild = !!(window.__isWild && window.__isWild(card));
  const src = usingStainedGlass() ? stainedGlassSrc(card) : '';
  if (src) {
    const alt = escapeHtml(card.rank + ' de ' + card.suit);
    return `<img class="sg-face${typeof sgLoaded !== 'undefined' && sgLoaded.has(src) ? ' loaded' : ''}" alt="${alt}" src="${src}" draggable="false">` +
      (wild && mark ? '<span class="wild" title="wild (1 de Oros)">★</span>' : '');
  }
  if (wild) return marcaFaceHtml();
  if (compact) {
    return `<span class="tc-rank">${card.rank}</span><span class="tc-emblem">${suitEmblem(card.suit)}</span>`;
  }
  return `<span class="rank">${card.rank}</span>` +
    `<span class="emblem-wrap">${suitEmblem(card.suit)}</span>`;
}

// Suit emblems (Dec 8, 2026, suits-v2 final, chosen by Dannel): flat shapes
// in fill=currentColor so each takes its suit ink from the card.
//   Oros    = a four-point star in a round band
//   Copas   = a faceted chalice
//   Espadas = a sword
//   Bastos  = a club with pointed stick ends
const SUIT_SVG = {
  Oros: '<path fill-rule="evenodd" d="M4 50a46 46 0 1 0 92 0a46 46 0 1 0-92 0ZM16 50a34 34 0 1 0 68 0a34 34 0 1 0-68 0Z"/><path d="M50 22 57.78 42.22 78 50 57.78 57.78 50 78 42.22 57.78 22 50 42.22 42.22Z"/>',
  Copas: '<path d="M14 6H86V28L70 44H30L14 28Z"/><path d="M50 38 64.32 57 50 76 35.68 57Z"/><path d="M45 72H55L86 94H14Z"/>',
  Espadas: '<path d="M50 4 64 22V64H36V22Z"/><path d="M18 64h64v11H18Z"/><path d="M45 73h10v14H45Z"/><path d="M43 91a7 7 0 1 0 14 0a7 7 0 1 0-14 0Z"/>',
  Bastos: '<g transform="translate(50 50) rotate(38) scale(1.06) translate(-50 -50)"><path d="M32.38 9 50-4 67.62 9 69 21 61 85 59.76 91 50 104 40.24 91 39 85 31 21Z"/><path d="M17 40a11 11 0 1 0 22 0a11 11 0 1 0-22 0Z"/><path d="M61 64a11 11 0 1 0 22 0a11 11 0 1 0-22 0Z"/></g>',
};
function suitEmblem(suit) {
  const body = SUIT_SVG[suit];
  if (!body) {
    // An unknown suit warns and draws nothing, so a bad suit is noticed, not trusted.
    console.warn(`[suitEmblem] unknown suit: ${suit}`);
    return '';
  }
  return `<svg viewBox="0 0 100 100" class="emblem" fill="currentColor" aria-hidden="true">${body}</svg>`;
}
// The wild 1 de Oros wears the brand mark instead of a rank and coin (Dec 8,
// 2026, marca v3). Two cuts: large at table size, small (heavier ring) below
// ~50px card width; CSS shows one. The horizon line is its own span.
const MARCA_RING = '<path fill-rule="evenodd" d="M106.8 274.2a269.4 269.4 0 1 0 538.8 0a269.4 269.4 0 1 0-538.8 0ZM193.6 251.6a216 216 0 1 0 432 0a216 216 0 1 0-432 0Z"/>';
const MARCA_LARGE = `<svg class="marca-mark marca-large" viewBox="106.8 4.8 538.8 538.8" fill="currentColor" aria-hidden="true">${MARCA_RING}<circle cx="409.6" cy="251.4" r="164" fill="none" stroke="currentColor" stroke-width="19.8"/><rect x="443.1" y="163.7" width="46.6" height="46.6"/></svg>`;
const MARCA_SMALL = `<svg class="marca-mark marca-small" viewBox="106.8 4.8 538.8 538.8" fill="currentColor" aria-hidden="true">${MARCA_RING}<circle cx="409.6" cy="251.4" r="164" fill="none" stroke="currentColor" stroke-width="46.852"/><rect x="420.974" y="163.574" width="46.852" height="46.852"/></svg>`;
// The Classic deck tile (solo and room pickers) wears the same brand-mark wild
// as the updated classic deck, so the picker matches the cards in play.
function fillClassicThumbs() {
  document.querySelectorAll('.deck-thumb-classic').forEach((el) => {
    if (!el.firstChild) el.innerHTML = MARCA_SMALL + '<span class="dt-horizon"></span>';
  });
}
function marcaFaceHtml() {
  return `<span class="marca">${MARCA_LARGE}${MARCA_SMALL}</span><span class="horizon" aria-hidden="true"></span>` +
    '<span class="sr-only">1 de Oros (wild)</span>';
}

// Dec 31, 2026 (Dannel: "cards go blank before loading the face"): the hand
// is rebuilt on every 1.2s table poll. A brand-new <img> can paint blank for a
// frame in Safari, so a rebuilt card takes back the already-painted image
// element it showed before (moved, never reloaded) when that one is free.
const sgImgPool = new Map();
function reuseFaceImg(el) {
  const fresh = el && el.querySelector && el.querySelector('img.sg-face');
  if (!fresh) return;
  const src = fresh.getAttribute('src');
  const pool = sgImgPool.get(src) || [];
  const old = pool.find((img) => img && img !== fresh && !img.isConnected);
  if (old) {
    fresh.replaceWith(old);
    old.classList.add('loaded');
    sgImgPool.set(src, pool.filter((img) => img !== old && img !== fresh).concat(old));
  } else {
    if (fresh.complete && fresh.naturalWidth > 0) fresh.classList.add('loaded');
    pool.push(fresh);
    sgImgPool.set(src, pool.filter((img, i, arr) => img && arr.indexOf(img) === i).slice(-10));
  }
}
function facePaintKey(html) {
  return String(html || '').replace(/ loaded/g, '');
}
// Full card as a styled element with a BIG number and the suit emblem.
function renderCardEl(c, { clickable, onClick, reorderable } = {}) {
  const el = document.createElement('div');
  el.className = `card ${faceClass(c)}`;
  el.dataset.id = c.id;
  el.innerHTML = cardFaceHtml(c, { mark: true });
  reuseFaceImg(el);
  if (onClick) el.onclick = onClick;            // wire the handler whenever one is given
  if (clickable) el.classList.add('clickable');
  else if (!onClick) el.classList.add('disabled'); // grey only if truly inert
  if (reorderable) el.classList.add('reorderable');
  return el;
}
window.renderCard = renderCardEl;
window.renderCardBack = function renderCardBack() {
  const el = document.createElement('div');
  el.className = 'card back';
  return el;
};
window.ChinchonTutorialNav = {
  isInLobbyOrSignedIn() {
    return !!(state.account || state.lobbyToken);
  },
  goToLobby() {
    if (state.lobbyToken) {
      show($('globby'));
      $('lobby-enter').classList.add('hidden');
      showLobbyMain();
    } else if (state.account) {
      show($('globby'));
      enterLobby();
    } else {
      show($('globby'));
      $('lobby-enter').classList.remove('hidden');
      $('lobby-main').classList.add('hidden');
    }
  },
  goToStart() {
    show($('globby'));
    $('lobby-enter').classList.remove('hidden');
    $('lobby-main').classList.add('hidden');
  },
};

// Edge-triggered animations: only fire once per meaningful state change, so the
// 1.2s poll re-render never replays them.
const _animState = { roundKey: null, discardId: null, close: false, layoff: false, gameover: false, reshuffleSeen: 0, reshuffleTimer: null, runHintKey: '', runHintTimer: null, pendingThrow: false, chatSeen: 0 };
function onceAnimate(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth; // force reflow so the animation restarts
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}

function render() {
  const live = state.view;
  if (!live || !live.started) return;
  paintWatching($('table-watching'), live.watchingCount, !!live.potmTiebreak);
  renderSoundToggle();
  if (Array.isArray(live.unlockedDecks)) noteUnlockedDecks(live.unlockedDecks);
  if (live.hispaniaBack) state.hispaniaBack = live.hispaniaBack;
  else if (live.cardDeck !== 'hispania') state.hispaniaBack = null;
  noteCardDeck(live.cardDeck);
  // Shadow drives the table (piles, seat ring, felt) while a watched turn
  // replays. canAct/phase stay on the server so your controls unlock the
  // moment it is your turn, and the hand below is never the thing animating.
  const v = shownView(live);
  const canAct = !!live.isYourTurn && !live.spectator;
  if (live.spectator) live.yourHand = [];
  const phase = live.phase;
  const replaying = !!state.shadow;
  const mineShown = window.__yourTurnShown(live, replaying);
  // An action error belongs to the turn/phase it was raised in; once the
  // server moves on it would contradict the table, so clear it (Nov 8).
  const sk = window.__statusKey(live);
  if (sk !== _statusKey) { _statusKey = sk; $('status').textContent = ''; }

  // Room tag on top of the scoreboard ("Room: XXXX" / "Sala: XXXX"). Once a
  // game has started the code is only the room's name, never "room code".
  $('room-code-tag').textContent = v.code ? `${t('roomNameLabel')} ${v.code}` : '';
  renderModeBadge(v);
  renderPokerTable(v);
  renderXpToWin(v);
  renderModeBanner(v);
  renderTurnClock(live);
  renderVoiceCall(v.voiceLink);
  renderTableVoice(v);
  renderSoloPause(live);

  // Scoreboard: order = join order (host first). Dot = live connection status.
  // Playing/eliminated show their score; a dropped (spectator) player shows "–".
  // The host sees a Kick button on every other player (sends them back to lobby).
  // Dec 9, 2026 (Dannel): tapping the scores swaps them for a points-per-round
  // table; it goes back to the usual totals on the next tap or by itself.
  const sbEl = $('scoreboard');
  sbEl.title = t('roundsHint');
  sbEl.setAttribute('role', 'button');
  sbEl.setAttribute('aria-expanded', state.showRounds ? 'true' : 'false');
  sbEl.classList.toggle('showing-rounds', !!state.showRounds);
  if (state.showRounds) {
    sbEl.innerHTML = roundsTableHtml(v);
    const wrap = sbEl.querySelector('.rounds-wrap');
    if (wrap) wrap.scrollTop = wrap.scrollHeight; // latest round in view
  } else sbEl.innerHTML = v.scoreboard
    .map((p) => {
      const dot = p.spectator ? 'red' : !p.connected ? 'red' : (p.away || p.dropped) ? 'amber' : 'green';
      const title = p.spectator ? 'disconnected' : !p.connected ? 'disconnected' : (p.away || p.dropped) ? 'idle' : 'connected';
      const dotEl = `<span class="dot dot-${dot}" title="${title}"></span>`;
      const score = p.spectator ? '–' : (v.gameMode === 'poker' && p.chips != null ? p.chips : p.total);
      // Kick is only offered in all-human games (no bots present), and only
      // to the host. Bots (solo/tutorial) manage themselves — no kick option.
      const anyBots = v.scoreboard.some((p) => p.isBot);
      const kick = (v.isHost && !anyBots && p.kickSeatId && p.kickSeatId !== state.seatId)
        ? ` <button class="kick" data-kick="${p.kickSeatId}" title="Send back to the lobby">✕</button>`
        : '';
      return `<div class="row ${p.out ? 'out' : ''}">${dotEl}${nameWithFlagHtml(p)} ${scoreBadge(score)}${p.out ? ' · ' + t('out') : ''}${awayTagHtml(p)}${kick}</div>`;
    })
    .join('');

  // Turn banner: include phase context so players know what to do next.
  if (v.gameOver) {
    $('turn-banner').textContent = v.gameMode === 'poker' ? t('pokerRunSummary') : `🏆 ${winnerShown(v)} ${t('gameOver')}`;
  } else if (v.tiebreak) {
    $('turn-banner').textContent = t('tiebreakRound');
  } else if (mineShown) {
    const phaseLabel = phase === 'draw'
      ? (lang === 'es' ? '— Roba' : '— Draw')
      : phase === 'discard'
        ? (lang === 'es' ? '— Descarta' : '— Discard')
        : '';
    const pokerBet = v.gameMode === 'poker' && v.poker && v.poker.betting;
    $('turn-banner').textContent = `${t('yourTurn')} ${pokerBet ? (lang === 'es' ? '— Apuesta' : '— Bet') : phaseLabel}`.trim();
  } else if (v.paused) {
    $('turn-banner').textContent = t('soloPausedTitle');
  } else {
    const wattee = (v.waiting && dn(v.waiting)) || (replaying ? seatName(v.turnSeat) : '');
    const text = wattee
      ? (lang === 'es' ? `Esperando a ${wattee}…` : `Waiting for ${wattee}…`)
      : t('waiting');
    $('turn-banner').textContent = text;
  }

  // Big whose-turn marker over the table (see renderTurnMarker).
  renderTurnMarker(v, mineShown, replaying);

  // Connection / waiting / spectator banner
  renderStatusBanner(v);

  // Alone notice: shown when the other human leaves a 2-player game.
  const aloneEl = $('alone-notice');
  if (aloneEl) {
    aloneEl.classList.toggle('hidden', !v.aloneNotice);
  }

  // Per-room chat (shown while the room/game is up; cleared on rematch)
  renderChat(v);

  // Game-over panel (Slice 3)
  const go = $('gameover');
  // Game over sits OVER the table (Nov 3, 2026, Dannel): the last hand's cards
  // and melds stay where they were, chat stays open; no separate screen.
  const tableEl = $('table');
  if (tableEl && go && go.parentNode !== tableEl && tableEl.appendChild) tableEl.appendChild(go);
  if (v.gameOver) {
    $('btn-rematch').textContent = t('playAgain');
    if (v.gameMode === 'poker') $('btn-rematch').textContent = t('pokerPlayAnother');
    $('btn-tolobby').textContent = t('leave');
    if (!_animState.gameover) onceAnimate(go, 'appear');
    _animState.gameover = true;
    go.classList.remove('hidden');
    $('go-title').textContent = t('goTitle');
    renderModeBadge(v);
    renderXpGained(v.xpGained);
    if (renderPokerSummary(v)) {
      renderXpGained(null);
    } else {

    // Leaderboard: winner first, then everyone else by ELIMINATION ORDER
    // (last eliminated just under the winner, first eliminated at the bottom).
    // Players still in the game (eliminatedRank 0) rank just below the winner.
    const board = $('go-board');
    board.innerHTML = '';
    const players = (v.scoreboard || []).slice();
    const rank = (p) => (p.name === v.winner ? Infinity : (p.eliminatedRank || 0) === 0 ? Infinity - 1 : p.eliminatedRank);
    const ranked = players.slice().sort((a, b) => rank(b) - rank(a));
    for (const p of ranked) {
      const row = document.createElement('div');
      row.className = 'go-row' + (p.name === v.winner ? ' winner' : '') + (p.out ? ' out' : '');
      const name = document.createElement('span');
      name.className = 'go-name';
      name.innerHTML = (p.name === v.winner ? '🏆 ' : '') + nameWithFlagHtml(p);
      const score = document.createElement('span');
      // Chinchon winner: no points shown (already in the header). Others: their
      // total, as a black number on a white badge (Nov 3, 2026).
      const noPts = p.name === v.winner && v.chinchonWin;
      score.className = noPts ? 'go-score' : 'go-score score-badge';
      score.textContent = noPts ? '' : p.total;
      row.appendChild(name);
      row.appendChild(score);
      board.appendChild(row);
    }

    renderReveal($('go-reveal'), v.roundReveal);
    const outNames = (v.scoreboard || []).filter((p) => p.out).map((p) => dn(p));
    $('go-eliminated').textContent = outNames.length
      ? `${t('eliminated')}: ${outNames.join(', ')}`
      : '';

    // Rematch pending window (15s countdown from the server, or held by host). Lobby watchers
    // can join the rematch; the starter (host) may HOLD the countdown (tap
    // again to resume) — there is no "start now" button; it auto-starts at 0.
    const pendingEl = $('go-pending');
    const holdBtn = $('btn-hold');
    if (v.pending) {
      pendingEl.classList.remove('hidden');
      pendingEl.textContent = v.pending.hold
        ? `On hold by the host, ${dn({ name: v.pending.hostName, guest: v.pending.guest })} — waiting to start`
        : `Next game starts in ${v.pending.secondsLeft}s (room ${v.pending.code})`;
      const isStarter = v.pending.isStarter;
      holdBtn.classList.toggle('hidden', !isStarter);
      holdBtn.textContent = v.pending.hold ? t('resume') : t('hold');
    } else {
      pendingEl.classList.add('hidden');
      holdBtn.classList.add('hidden');
    }
    }
  } else {
    go.classList.add('hidden');
    _animState.gameover = false;
  }

  // Table seats: opponents around the rim (face-down fans + name, counts only,
  // never their cards), you at the near rim. The turn ring orbits the active seat.
  renderTableSeats(v);
  const yourArea = $('your-area');
  if (yourArea) yourArea.classList.toggle('hidden', !!(v.gameOver && v.gameMode === 'poker'));
  renderFeltRules(v);
  renderShuffledFelt(v);

  // Center piles
  $('stock-count').textContent = v.stockCount;
  const stockPile = $('stock');
  const discardPile = $('discard');
  const canDraw = canAct && phase === 'draw';
  stockPile.classList.toggle('tappable', canDraw);
  discardPile.classList.toggle('tappable', canDraw);
  stockPile.classList.toggle('disabled-pile', !canDraw);
  discardPile.classList.toggle('disabled-pile', !canDraw);
  // Surface a stock reshuffle as a brief note (no cap on recycles per your rules).
  const rn = $('reshuffle-note');
  if (v.lastReshuffle && v.lastReshuffle !== _animState.reshuffleSeen && Date.now() - v.lastReshuffle < 6000) {
    _animState.reshuffleSeen = v.lastReshuffle;
    rn.classList.remove('hidden');
    clearTimeout(_animState.reshuffleTimer);
    _animState.reshuffleTimer = setTimeout(() => rn.classList.add('hidden'), 3000);
  }
  const takeActive = !!(state.drawFx && state.drawFx.takeActive && state.drawFx.showUnder);
  const shownTop = takeActive ? (state.drawFx.under || null) : v.discardTop;
  const trayView = takeActive
    ? { ...v, discardHistory: (v.discardHistory || []).slice(0, -1), discardTop: shownTop }
    : v;
  renderDiscardTray(trayView);
  const dt = $('discard-top');
  const dtKey = shownTop ? `${shownTop.suit}-${shownTop.rank}` : null;
  if (dtKey !== _animState.discardId) {
    _animState.discardId = dtKey;
    if (shownTop) {
      // Edge-triggered: YOUR own discard (pendingThrow set in doDiscard) pops
      // with a throw; anyone else's new top just slides in. Keyed on dtKey, so
      // it never replays on the 1.2s poll. The flag is one-shot.
      const cls = _animState.pendingThrow ? 'thrown' : 'slide-in';
      _animState.pendingThrow = false;
      onceAnimate(dt, cls);
    }
  }
  if (shownTop) {
    // Dec 31, 2026 (Dannel: "cards go blank before loading the face"): the
    // table redraws every poll; keep the same face element when the top card
    // has not changed, so Safari never repaints it blank. The loaded class is
    // not part of the key: adding it after the first paint used to rebuild
    // the image and flash a blank card.
    const faceHtml = cardFaceHtml(shownTop, { mark: true });
    const faceKey = facePaintKey(faceHtml);
    if (dt.dataset.faceHtml !== faceKey) {
      dt.innerHTML = faceHtml;
      dt.dataset.faceHtml = faceKey;
      reuseFaceImg(dt);
    }
    dt.className = `discard-top ${faceClass(shownTop)}`;
  } else {
    dt.innerHTML = '';
    dt.dataset.faceHtml = '';
    dt.className = 'discard-top';
  }
  applyDrawFx();

  // Your hand. The freshly-drawn card is pinned to a LOCKED 8th slot; the
  // player chooses which of the original 7 to throw (tap-to-discard). The 7
  // are reorderable while waiting / on the draw turn.
  const handWrap = $('hand');
  handWrap.innerHTML = '';
  const handLen = v.yourHand.length;
  // Deal-in only when a fresh 7 appears (new round, rejoin). Going from 8 to 7
  // is just your own discard, and replaying it there looked like a reshuffle
  // (Dec 9, 2026). The order itself never changed; only the animation did.
  if (handLen === 7 && _animState.handLen !== 7 && _animState.handLen !== 8) onceAnimate(handWrap, 'deal-anim');
  if (handLen === 5 && _animState.handLen !== 5 && _animState.handLen !== 6) onceAnimate(handWrap, 'deal-anim');
  _animState.handLen = handLen;

  const drawn = v.lastDrawnId ? v.yourHand.find((c) => c.id === v.lastDrawnId) : null;
  const seven = drawn ? v.yourHand.filter((c) => c.id !== drawn.id) : v.yourHand.slice();

  // Reconcile the saved display order against the 7 (the drawn card is never
  // reorderable, so it stays out of handOrder).
  const liveIds = new Set(seven.map((c) => c.id));
  state.handOrder = state.handOrder.filter((id) => liveIds.has(id));
  for (const c of seven) if (!state.handOrder.includes(c.id)) state.handOrder.push(c.id);
  const byId = new Map(seven.map((c) => [c.id, c]));
  const ordered = state.handOrder.map((id) => byId.get(id)).filter(Boolean);

  // Close flow (Dec 19, 2026): a tap discards. When Close is offered, that
  // button sits alone above the hand. Close then asks for the throw, sets
  // that card aside, and the player builds melds; Confirm calls the server.
  const discarding = canAct && phase === 'discard';
  const drawnLen = pokerHandTarget(v) + 1;
  const pendingClose = !!(state.closeMode && state.closeMode.pendingDiscard && discarding && (v.yourHand.length === 8 || v.yourHand.length === drawnLen));
  const pickingThrow = !!(state.closeMode && state.closeMode.pickingThrow && !state.closeMode.pendingDiscard && discarding && (v.yourHand.length === 8 || v.yourHand.length === drawnLen));
  const arranging = (canAct && phase === 'arrange') || pendingClose || pickingThrow;
  const alwaysClose = v.gameMode === 'minus10' || v.gameMode === 'chinchon' || v.gameMode === 'oneKillerRound';
  const pickClose = discarding && v.yourHand.length === 8 && (!!v.canClose || alwaysClose) && !pendingClose && !pickingThrow;
  const pickCloseFive = discarding && v.gameMode === 'poker' && v.handSize === 5 && v.yourHand.length === 6 && !!v.canClose && !pendingClose && !pickingThrow;
  const handKey = v.yourHand.map((c) => c.id).sort().join(',');
  if (arranging) {
    if (!state.closeMode || !state.closeMode.arrange || (state.closeMode.handKey !== handKey && !pendingClose && !pickingThrow)) {
      const heldIds = new Set(v.yourHand.map((c) => c.id));
      const survivingGroups = (groups) => (Array.isArray(groups) ? groups : [])
        .map((g) => g.filter((id) => heldIds.has(id)))
        .filter((g) => g.length > 0);
      // Keep laid groups across the 8-to-7 hand change after Discard & close.
      // Dropping them rebuilt closeMode with [] and Confirm then posted no melds.
      const kept = Array.isArray(state.pendingCloseMelds)
        ? state.pendingCloseMelds.map((g) => [...g])
        : survivingGroups(state.closeMode && state.closeMode.arrange ? state.closeMode.groups : []);
      state.closeMode = {
        groups: kept, sel: new Set(), handKey, msg: (state.closeMode && state.closeMode.msg) || '', arrange: true,
        pickingThrow: !!(state.closeMode && state.closeMode.pickingThrow),
        pendingDiscard: state.closeMode && state.closeMode.pendingDiscard,
      };
    }
  } else if (state.closeMode) {
    state.closeMode = null;
  }
  if (!pickClose && !pickCloseFive && !pickingThrow) state.closePick = null;
  else if (state.closePick && !v.yourHand.some((c) => c.id === state.closePick)) state.closePick = null;
  const cm = state.closeMode;
  const grouped = new Set(cm ? cm.groups.flat() : []);
  if (pendingClose && state.closeMode.pendingDiscard) grouped.add(state.closeMode.pendingDiscard);
  for (const id of window.__tabledHandIds(live, v)) grouped.add(id);

  const reorderable = !cm && !pickingThrow && (!canAct || phase === 'draw');
  const onHandClick = (c) => {
    if (pickingThrow) { pickCloseThrow(c); return; }
    if (arranging) { arrangeTap(c.id); return; }
    if (discarding) { doDiscard(c, false); return; }
    if (state.swapPick === c.id) { state.swapPick = null; return; }
    if (!state.swapPick) { state.swapPick = c.id; return; }
    const i = state.handOrder.indexOf(state.swapPick);
    const j = state.handOrder.indexOf(c.id);
    [state.handOrder[i], state.handOrder[j]] = [state.handOrder[j], state.handOrder[i]];
    state.swapPick = null;
    render();
  };
  const placeHandCard = (el, c) => { handWrap.appendChild(el); };
  for (const c of ordered) {
    if (grouped.has(c.id)) continue;
    const el = renderCardEl(c, {
      clickable: discarding || arranging,
      reorderable,
      onClick: () => onHandClick(c),
    });
    if (reorderable && state.swapPick === c.id) el.classList.add('picked');
    if (reorderable) el.classList.add('reorderable');
    if (cm && cm.sel.has(c.id)) el.classList.add('selected');
    placeHandCard(el, c);
  }

  // Locked 8th slot: the card just drawn. It IS discardable (you only learn its
  // identity after drawing, so it must be a valid throw) — but not reorderable.
  // Close mode (Nov 3, 2026, Dannel): the 8th card is just another card in the
  // row while you build your melds: no arrow, no gap, no dashed slot.
  const flatHand = arranging;
  if (handWrap.classList) {
    handWrap.classList.toggle('close-mode', flatHand);
    handWrap.classList.toggle('close-pick', !!pickingThrow);
  }
  if (drawn && !grouped.has(drawn.id)) {
    if (!flatHand) {
      const sep = document.createElement('div');
      sep.className = 'hand-sep';
      sep.textContent = '⟶';
      handWrap.appendChild(sep);
    }
    const el = renderCardEl(drawn, {
      clickable: discarding || arranging,
      onClick: () => onHandClick(drawn),
    });
    if (!flatHand) el.classList.add('drawn-locked');
    if (cm && cm.sel.has(drawn.id)) el.classList.add('selected');
    placeHandCard(el, drawn);
  }

  const actionBar = $('close-actions');
  if (actionBar && actionBar.classList) {
    if (pickClose) {
      actionBar.classList.remove('hidden');
      actionBar.innerHTML = '';
      actionBar.appendChild(closeThrowControl(v));
    } else if (pickCloseFive) {
      actionBar.classList.remove('hidden');
      actionBar.innerHTML = '';
      actionBar.appendChild(closeThrowControl(v));
    } else {
      actionBar.classList.add('hidden');
      actionBar.innerHTML = '';
    }
  }
  const aside = $('closing-aside');
  if (aside && aside.classList) {
    const pendingId = pendingClose && state.closeMode ? state.closeMode.pendingDiscard : null;
    const asideCard = pendingId ? v.yourHand.find((c) => c.id === pendingId) : null;
    if (asideCard) {
      aside.classList.remove('hidden');
      aside.innerHTML = '';
      const lab = document.createElement('div');
      lab.className = 'aside-label';
      lab.textContent = t('closeDiscardTag');
      const el = renderCardEl(asideCard, {});
      el.classList.add('close-discard');
      el.dataset.tag = t('closeDiscardTag');
      aside.appendChild(lab);
      aside.appendChild(el);
    } else {
      aside.classList.add('hidden');
      aside.innerHTML = '';
    }
  }

  // Deadwood stays as a reference; live combination hints are intentionally
  // NOT shown so the player does their own counting (mirrors the TTY client).
  $('deadwood').textContent = `${t('deadwood')} ${v.yourDeadwood}`;
  const melds = $('melds');
  melds.innerHTML = '';

  // Close availability is surfaced ONLY through the Close button (shown on the
  // 8-card discard turn below, when a close exists) — no "you can close now"
  // hint text and never a suggested meld. The player lays out their own melds.
  const hintEl = $('run-hint');
  if (hintEl) {
    hintEl.classList.add('hidden');
    hintEl.classList.remove('show');
  }
  if (_animState.runHintTimer) { clearTimeout(_animState.runHintTimer); _animState.runHintTimer = null; }
  _animState.runHintKey = '';


  // After Close, this step only arranges the seven and confirms. Discard and
  // Close are not offered again. Cancel is shown only while the closing
  // discard is still just set aside (not yet sent to the server).
  const co = $('close-options');
  co.innerHTML = '';
  if (arranging && cm && cm.arrange) {
    if (!_animState.close) { onceAnimate(co, 'appear'); }
    _animState.close = true;
    const btn = (id, cls, label, onClick) => {
      const b = document.createElement('button');
      b.id = id; b.className = cls; b.textContent = label; b.onclick = onClick;
      co.appendChild(b);
      return b;
    };
    if (cm.msg) {
      const help = document.createElement('div');
      help.id = 'close-help';
      help.className = 'close-prompt';
      help.textContent = cm.msg;
      co.appendChild(help);
    }
    if (cm.sel.size >= 3) btn('btn-lay', 'close-btn lay-btn', t('makeMeld'), makeMeld);
    // Confirm shows once the close is complete with nothing raised: a loose
    // card left (Lay never closes those), a card lifted back, or a restored screen.
    if (state.closeCommitting) {
      const wait = document.createElement('div');
      wait.id = 'close-wait';
      wait.className = 'close-prompt';
      wait.setAttribute('role', 'status');
      wait.textContent = t('closingBadge');
      co.appendChild(wait);
    }
    if (!cm.pickingThrow && !cm.sel.size && arrangeComplete(cm, v.yourHand)) btn('btn-close-confirm', 'close-btn', t('confirmMelds'), confirmArrange);
    if ((cm.pendingDiscard || cm.pickingThrow) && !cm.committing && !state.closeCommitting) btn('btn-close-cancel', 'close-cancel', t('cancel'), cancelPendingClose);
  } else {
    _animState.close = false;
  }

  // R24: a false close shows that player's hand to the whole table.
  renderFalseClose(v);

  // ---- Slice 2: interactive lay-off board ----
  // Dec 15, 2026 (Dannel, room TOMO): the lay-off board waits until a bot's
  // close has played on the table, never before its melds land.
  const inLayoff = window.__layoffShown(live, v, replaying);
  $('layoff-area').classList.toggle('hidden', !inLayoff);
  if (inLayoff && !_animState.layoff) onceAnimate($('layoff-area'), 'appear');
  _animState.layoff = inLayoff;
  // During lay-off, hide the normal hand/discard controls.
  $('your-area').classList.toggle('hidden', inLayoff);
  $('controls').classList.toggle('hidden', inLayoff);
  if (inLayoff) renderLayoff(live.layoff);
  // Melds face up on the felt: the closer's groups while building them, then
  // every meld on the table during the lay-off (with the seat that laid it).
  // At game over the last round's melds stay on the felt, untouched.
  // Nov 8 (Dannel): a finished round pauses with every meld on the felt
  // (the bots' included) until a player taps Next round.
  const roundEnd = !!live.roundEnd && !inLayoff;
  $('round-end').classList.toggle('hidden', !roundEnd || replaying);
  if (roundEnd) {
    // Keep #your-area in layout (reserved action slot + hand height) so the
    // felt and hand do not jump; #round-end overlays the south slot.
    renderRoundEnd(live);
  }
  const finalLo = !inLayoff && (v.gameOver || roundEnd) && v.finalTable
    ? { ...v.finalTable, phase: 'done', done: true, isYourTurn: false }
    : null;
  renderFelt(v, inLayoff ? null : cm, inLayoff ? v.layoff : finalLo);
  if (!state.code) closeMeldZoom();
  state.shownTable = cloneTable(v);
  syncCloseIntent();
}

// Each seat's counted cards, face up, with the points they score (Nov 8).
// Used by the round-over panel and the game-over panel.
function renderReveal(box, reveal) {
  if (!box) return;
  box.innerHTML = '';
  if (reveal && reveal.poker) {
    const seats = Array.isArray(reveal.seats) ? reveal.seats : [];
    for (const r of seats) {
      const row = document.createElement('div');
      row.className = 're-row';
      const name = document.createElement('span');
      name.className = 're-name';
      name.textContent = r.name || '';
      const cards = document.createElement('span');
      cards.className = 're-cards';
      if (r.folded) cards.textContent = t('pokerFolded');
      else for (const c of r.hand || []) cards.appendChild(renderCardEl(c));
      const pts = document.createElement('span');
      pts.className = 'score-badge';
      pts.textContent = r.deadwood == null ? (r.chips == null ? '' : String(r.chips)) : String(r.deadwood);
      row.appendChild(name); row.appendChild(cards); row.appendChild(pts);
      box.appendChild(row);
    }
    return;
  }
  for (const r of Array.isArray(reveal) ? reveal : []) {
    if (!r.playing) continue;
    const row = document.createElement('div');
    row.className = 're-row';
    const name = document.createElement('span');
    name.className = 're-name';
    name.innerHTML = nameWithFlagHtml(r);
    const cards = document.createElement('span');
    cards.className = 're-cards';
    for (const c of r.cards || []) cards.appendChild(renderCardEl(c));
    const pts = document.createElement('span');
    pts.className = 'score-badge';
    pts.textContent = r.points == null ? '' : (r.points > 0 ? `+${r.points}` : String(r.points));
    row.appendChild(name); row.appendChild(cards); row.appendChild(pts);
    box.appendChild(row);
  }
}

// Round-end pause panel (Nov 8). Item 7 fills #re-board with each seat's
// counted cards.
function renderRoundEnd(v) {
  $('re-title').textContent = t('roundOverTitle');
  if (v && v.gameMode === 'poker') $('re-title').textContent = t('pokerShowdown');
  const btn = $('btn-next-round');
  btn.textContent = t('nextRound');
  btn.classList.toggle('hidden', !v.canContinueRound);
  $('re-wait').textContent = v.canContinueRound ? '' : t('waitingNextRound');
  if (typeof renderReveal === 'function') renderReveal($('re-board'), v.roundReveal);
}
$('btn-next-round').addEventListener('click', () => apiPost('/api/next-round'));

// ---- Card-based close (Oct 8, 2026) ----
function toggleCloseSel(id) {
  const cm = state.closeMode;
  if (!cm) return;
  if (cm.sel.has(id)) cm.sel.delete(id); else cm.sel.add(id);
  cm.msg = '';
  render();
}

// A set or a run, including one substitute wild and a run that ends 12-1.
// Mirrors src/melds.js. Confirm is still judged by the server.
function legalMeld(cards) {
  if (!cards || cards.length < 3) return false;
  const wild = (c) => c.rank === 1 && c.suit === 'Oros';
  const ranks = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
  const wilds = cards.filter(wild);
  const natural = cards.filter((c) => !wild(c));
  if (wilds.length <= 1 && natural.length && natural.every((c) => c.rank === natural[0].rank)) return true;
  if (cards.length > ranks.length || !natural.length) return false;
  const fits = (nats, subs) => {
    if (subs.length > 1) return false;
    if (!nats.every((c) => c.suit === nats[0].suit)) return false;
    const idxs = nats.map((c) => ranks.indexOf(c.rank));
    if (idxs.some((i) => i < 0) || new Set(idxs).size !== idxs.length) return false;
    const n = ranks.length;
    const starts = [];
    for (let s = 0; s + cards.length <= n; s++) starts.push(s);
    if (cards.length <= n) starts.push(n - cards.length + 1);
    return starts.some((start) => idxs.every((i) => (i - start + n) % n < cards.length));
  };
  if (wilds.length >= 1 && fits([wilds[0], ...natural], wilds.slice(1))) return true;
  return fits(natural, wilds);
}
window.__legalMeld = legalMeld;

// A refused Confirm leaves its reason in the status line, and laying or
// lifting a group doesn't change the round/turn/phase key that normally clears
// it. Clear it on every arrange edit so an old refusal never looks current.
function clearArrangeError() {
  const el = $('status');
  if (el) el.textContent = '';
}

// Arrange step: taps build a selection. A legal set or run groups on its own.
// Tapping a card that is already in a group takes that card back out.
function arrangeTap(id) {
  const cm = state.closeMode;
  const hand = state.view && state.view.yourHand;
  if (!cm || !hand) return;
  const byId = new Map(hand.map((c) => [c.id, c]));
  const gi = cm.groups.findIndex((g) => g.includes(id));
  if (gi >= 0) {
    const rest = cm.groups[gi].filter((x) => x !== id).map((x) => byId.get(x)).filter(Boolean);
    if (legalMeld(rest)) cm.groups[gi] = rest.map((c) => c.id);
    else cm.groups.splice(gi, 1);
    cm.msg = '';
    clearArrangeError();
    render();
    return;
  }
  // Dec 9, 2026 (Dannel): nothing groups by itself. Tap as many cards as the
  // group needs (3, 4, or all 7 for a chinchon), then press Lay once.
  if (cm.sel.has(id)) cm.sel.delete(id);
  else cm.sel.add(id);
  cm.msg = '';
  clearArrangeError();
  render();
}

// Lay the raised cards as one group, then lay whatever is left for the player
// when it makes a group too (the three after a set of four, or the rest of a
// 3+3+1 with the one loose card left out).
function makeMeld() {
  const cm = state.closeMode;
  const hand = state.view && state.view.yourHand;
  if (!cm || !hand) return;
  if (cm.sel.size < 3) { cm.msg = t('selectLay'); render(); return; }
  const byId = new Map(hand.map((c) => [c.id, c]));
  const chosen = [...cm.sel].map((x) => byId.get(x)).filter(Boolean);
  if (!legalMeld(chosen)) { cm.msg = t('notMeld'); render(); return; }
  cm.groups.push(chosen.map((c) => c.id));
  cm.sel.clear();
  autoLayRest(cm, hand);
  cm.msg = '';
  clearArrangeError();
  render();
  // Dec 9, 2026 (Dannel): Lay closes the round by itself only for a chinchon
  // or a -10 (every card placed). With a loose card left, Confirm shows, so
  // the closer can still shed it onto a meld in the lay-off (R29, R44).
  if (arrangeComplete(cm, hand) && looseCards(cm, hand).length === 0) confirmArrange();
}

function looseCards(cm, hand) {
  const used = new Set(cm.groups.flat());
  if (cm.pendingDiscard) used.add(cm.pendingDiscard);
  return hand.filter((c) => !used.has(c.id));
}

function arrangeComplete(cm, hand) {
  if (!cm || cm.committing || state.closeCommitting) return false;
  // Minus 10: Confirm is always offered so a miss can become a false close.
  if (state.view && (state.view.gameMode === 'minus10' || state.view.gameMode === 'chinchon' || state.view.gameMode === 'oneKillerRound')) return true;
  if (!cm.groups.length) return false;
  const loose = looseCards(cm, hand);
  if (state.view && state.view.gameMode === 'poker' && pokerHandTarget(state.view) === 5) return true;
  return loose.length === 0 || (loose.length === 1 && closeCardValue(loose[0]) <= 5);
}

function autoLayRest(cm, hand) {
  const used = new Set(cm.groups.flat());
  if (cm.pendingDiscard) used.add(cm.pendingDiscard);
  const rest = hand.filter((c) => !used.has(c.id));
  if (rest.length < 3) return;
  if (legalMeld(rest)) { cm.groups.push(rest.map((c) => c.id)); return; }
  // One card may stay loose: keep the cheapest one out.
  let best = null;
  for (const loose of rest) {
    const others = rest.filter((c) => c !== loose);
    if (others.length >= 3 && legalMeld(others) && (!best || closeCardValue(loose) < closeCardValue(best.loose))) best = { loose, others };
  }
  if (best) cm.groups.push(best.others.map((c) => c.id));
}

// Dec 9, 2026 (Dannel): on a slow connection Confirm came back while the
// close was still going through, and a second press did nothing. The close
// now counts as committing until the server answers, whatever render rebuilds.
async function confirmArrange() {
  if (state.closeCommitting) return;
  state.closeCommitting = true;
  try { await confirmArrangeInner(); } finally { state.closeCommitting = false; if (state.view) render(); }
}

async function confirmArrangeInner() {
  const cm = state.closeMode;
  if (!cm || !cm.arrange || !state.view) return;
  if (!cm.groups.length && !(state.view && (state.view.gameMode === 'minus10' || state.view.gameMode === 'chinchon' || state.view.gameMode === 'oneKillerRound'))) { cm.msg = t('needMeld'); render(); return; }
  const melds = cm.groups.map((g) => [...g]);
  if (cm.pendingDiscard) {
    const card = state.view.yourHand.find((c) => c.id === cm.pendingDiscard);
    if (!card) return;
    cm.committing = true;
    state.pendingCloseMelds = melds;
    await doDiscard(card, true);
    // Post the groups captured at Confirm. Re-reading pendingCloseMelds after
    // the discard poll could see [] if render rebuilt closeMode first.
    if (state.view && state.view.phase === 'arrange') {
      if (state.closeMode && state.closeMode.arrange) {
        state.closeMode.groups = melds.map((g) => [...g]);
        state.closeMode.sel = new Set();
        state.closeMode.pendingDiscard = null;
      }
      state.pendingCloseMelds = null;
      await apiPost('/api/close-confirm', { melds });
    } else {
      state.pendingCloseMelds = null;
      if (state.closeMode) {
        state.closeMode.committing = false;
        render();
      }
    }
    return;
  }
  await apiPost('/api/close-confirm', { melds });
}

// Close sits alone above the hand while a close is offered. A tap on a card
// discards it. Close asks which card to throw, then opens the meld-building
// step; the server is called only when the player confirms the melds.
function closeThrowControl(v) {
  const wrap = document.createElement('div');
  wrap.className = 'close-act';
  const go = document.createElement('button');
  go.id = 'btn-discard-close';
  go.type = 'button';
  go.className = 'close-btn';
  go.textContent = t('close');
  go.onclick = (e) => { e.stopPropagation(); startClosePick(); };
  wrap.appendChild(go);
  return wrap;
}

function startClosePick() {
  const v = state.view;
  if (!v || v.yourHand.length !== pokerHandTarget(v) + 1) return;
  const handKey = v.yourHand.map((c) => c.id).sort().join(',');
  state.closeMode = { groups: [], sel: new Set(), handKey, msg: '', arrange: true, pickingThrow: true, pendingDiscard: null };
  state.closePick = null;
  render();
}

function closeThrowAllowed(card, v) {
  if (!card || !v) return false;
  if (v.gameMode === 'minus10' || v.gameMode === 'chinchon' || v.gameMode === 'oneKillerRound') return true;
  const info = (v.closeCards || []).find((c) => c.id === card.id);
  return !!(info && info.ok);
}

function pickCloseThrow(card) {
  const v = state.view;
  const cm = state.closeMode;
  if (!v || !card || !cm || !cm.pickingThrow) return;
  if (!closeThrowAllowed(card, v)) {
    const info = (v.closeCards || []).find((c) => c.id === card.id);
    cm.msg = info && info.reason === 'over' ? t('errOver100') : t('closeThrowNo');
    render();
    return;
  }
  startPendingClose(card);
}

function startPendingClose(card) {
  const v = state.view;
  if (!v || !card) return;
  const handKey = v.yourHand.map((c) => c.id).sort().join(',');
  state.closeMode = { groups: [], sel: new Set(), handKey, msg: '', arrange: true, pendingDiscard: card.id };
  state.closePick = card.id;
  render();
}

function cancelPendingClose() {
  state.closeMode = null;
  state.closePick = null;
  render();
}

function discardAndClose() {
  const cm = state.closeMode;
  if (!cm || !state.view) return;
  if (!cm.groups.length) { cm.msg = t('needMeld'); render(); return; }
  const discardId = closeDiscardFor(cm, state.view.yourHand);
  if (!discardId) { cm.msg = t('pickOneDiscard'); render(); return; }
  const card = state.view.yourHand.find((c) => c.id === discardId);
  if (!card) return;
  const melds = cm.groups.map((g) => [...g]);
  state.closeMode = null;
  doDiscard(card, true, melds);
}

// Closing discard (Nov 3, 2026, Dannel: 6-6-6, 4-4-4, 7, 1 must throw the 7).
// Mirrors scoring.defaultCloseDiscard: among the cards not in a meld, the
// highest value whose removal leaves a legal close (no leftover, or one worth
// <= 5); ties by id. The melds themselves are judged by the server and don't
// change with the choice, so only the leftovers matter here.
function closeCardValue(c) {
  if (c.suit === 'Oros' && c.rank === 1) return 0; // the wild
  return c.rank <= 7 ? c.rank : 10;
}
function defaultDiscardAmong(leftovers) {
  const sorted = leftovers.slice().sort((a, b) => closeCardValue(b) - closeCardValue(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const c of sorted) {
    const rest = sorted.filter((x) => x.id !== c.id);
    if (rest.length === 0 || (rest.length === 1 && closeCardValue(rest[0]) <= 5)) return c;
  }
  return null;
}
// One card tapped = the player's choice. Nothing tapped (and at least one meld
// laid) = the default. Two or more tapped = still building a meld: no discard.
function closeDiscardFor(cm, hand) {
  if (!cm || !cm.groups.length) return null;
  if (cm.sel.size === 1) return [...cm.sel][0];
  if (cm.sel.size > 1) return null;
  const grouped = new Set(cm.groups.flat());
  const d = defaultDiscardAmong(hand.filter((c) => !grouped.has(c.id)));
  return d ? d.id : null;
}
function markCloseDiscard(el) {
  el.classList.add('close-discard');
  el.dataset.tag = t('closeDiscardTag');
}

// A small face-up card for the felt (melds) and the false-close banner.
function feltCard(c) {
  return `<span class="fm-card ${faceClass(c)}">` + cardFaceHtml(c, { compact: true }) + '</span>';
}

// Table-meld gestures (Dec 29, 2026): double-tap or press-and-hold zooms;
// a single tap lays off the selected card. A lone tap with nothing selected
// (or when lay-offs are not allowed) only shows a short hint.
const MELD_ZOOM_HOLD_MS = 350;
const MELD_DOUBLE_TAP_MS = 280;
const meldZoom = { open: false, index: null, armed: false, pointerDown: false, groups: null, view: null, pendingTap: null };

function meldPointerIntent({ inspectable, canAttach, selectedCount, longPress, doubleTap }) {
  if (longPress || doubleTap) return (inspectable || canAttach) ? 'zoom' : 'none';
  if (canAttach && selectedCount === 1) return 'attach';
  if (canAttach && selectedCount > 1) return 'help';
  if (inspectable) return 'hint';
  return 'none';
}

function clearMeldPendingTap() {
  const pending = meldZoom.pendingTap;
  if (pending && pending.timer) clearTimeout(pending.timer);
  meldZoom.pendingTap = null;
}

function meldTapIsDouble(meldIndex) {
  const pending = meldZoom.pendingTap;
  return !!(pending && pending.index === meldIndex && (Date.now() - pending.at) <= MELD_DOUBLE_TAP_MS);
}

function noteMeldTap(meldIndex, onSingle) {
  clearMeldPendingTap();
  const pending = { index: meldIndex, at: Date.now(), timer: null };
  pending.timer = setTimeout(() => {
    if (meldZoom.pendingTap !== pending) return;
    meldZoom.pendingTap = null;
    onSingle();
  }, MELD_DOUBLE_TAP_MS);
  meldZoom.pendingTap = pending;
}

function showMeldTapHint(group) {
  const canAttach = !!(group && group.canAttach);
  const text = (canAttach && state.selected.size === 0) ? t('meldTapHint') : t('meldZoomHint');
  state.layoffMsg = { text, until: Date.now() + 4000 };
  $('layoff-status').textContent = text;
}

function meldZoomShouldDismiss({ roomOpen, showingTable, meldIndex, meldCount }) {
  if (!roomOpen || !showingTable) return true;
  if (meldIndex == null) return false;
  return !(meldIndex >= 0 && meldIndex < meldCount);
}

function meldZoomIsOpen() {
  const el = document.getElementById('meld-zoom');
  return !!(meldZoom.open && el && !el.classList.contains('hidden'));
}

function closeMeldZoom() {
  meldZoom.open = false;
  meldZoom.index = null;
  meldZoom.armed = false;
  clearMeldPendingTap();
  const el = document.getElementById('meld-zoom');
  if (el) el.classList.add('hidden');
}

function armMeldZoomDismiss() {
  const arm = () => { meldZoom.armed = true; };
  if (meldZoom.pointerDown) {
    const once = () => {
      document.removeEventListener('pointerup', once, true);
      document.removeEventListener('pointercancel', once, true);
      setTimeout(arm, 0);
    };
    document.addEventListener('pointerup', once, true);
    document.addEventListener('pointercancel', once, true);
  } else {
    setTimeout(arm, 0);
  }
}

function paintMeldZoom() {
  const groups = meldZoom.groups || [];
  const g = groups[meldZoom.index];
  const v = meldZoom.view;
  if (!g || !v) { closeMeldZoom(); return; }
  const owner = (v.opponents || []).find((o) => o.seat === g.owner);
  const ownerEl = document.getElementById('meld-zoom-owner');
  const lockedEl = document.getElementById('meld-zoom-locked');
  const cardsEl = document.getElementById('meld-zoom-cards');
  const closeBtn = document.getElementById('meld-zoom-close');
  const box = document.getElementById('meld-zoom');
  if (!ownerEl || !lockedEl || !cardsEl || !box) return;
  ownerEl.textContent = owner ? dn(owner) : '';
  lockedEl.textContent = t('meldZoomLocked');
  lockedEl.classList.toggle('hidden', !g.locked);
  if (closeBtn) closeBtn.setAttribute('aria-label', t('meldZoomClose'));
  box.setAttribute('aria-label', t('meldZoomLabel'));
  cardsEl.innerHTML = '';
  for (const c of g.cards || []) {
    const card = document.createElement('div');
    card.className = `card meld-zoom-card ${faceClass(c)}`;
    card.innerHTML = cardFaceHtml(c, { mark: true });
    cardsEl.appendChild(card);
  }
}

function openMeldZoom(meldIndex) {
  const groups = meldZoom.groups;
  if (!groups || !groups[meldIndex]) return;
  clearMeldPendingTap();
  meldZoom.open = true;
  meldZoom.index = meldIndex;
  meldZoom.armed = false;
  const box = document.getElementById('meld-zoom');
  if (box) box.classList.remove('hidden');
  paintMeldZoom();
  armMeldZoomDismiss();
}

function syncMeldZoom(v, lo) {
  const showingTable = !!lo;
  const meldCount = showingTable && Array.isArray(lo.table) ? lo.table.length : 0;
  if (!meldZoom.open) return;
  if (meldZoomShouldDismiss({
    roomOpen: !!(state.code && v),
    showingTable,
    meldIndex: meldZoom.index,
    meldCount,
  })) {
    closeMeldZoom();
    return;
  }
  paintMeldZoom();
}

function bindMeldInspect(el, meldIndex, group) {
  let holdTimer = null;
  let held = false;
  let startX = 0;
  let startY = 0;
  let secondTap = false;
  const clearHold = () => { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } };
  const intentNow = ({ longPress = false, doubleTap = false } = {}) => meldPointerIntent({
    inspectable: true,
    canAttach: !!group.canAttach,
    selectedCount: state.selected.size,
    longPress,
    doubleTap,
  });
  const runIntent = (intent) => {
    if (intent === 'attach' || intent === 'help') attachTo(meldIndex);
    else if (intent === 'zoom') openMeldZoom(meldIndex);
    else if (intent === 'hint') showMeldTapHint(group);
  };
  const finishTap = (asDouble) => {
    if (asDouble) {
      clearMeldPendingTap();
      runIntent(intentNow({ doubleTap: true }));
      return;
    }
    noteMeldTap(meldIndex, () => runIntent(intentNow()));
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button !== 0) return;
    meldZoom.pointerDown = true;
    held = false;
    secondTap = meldTapIsDouble(meldIndex);
    if (secondTap) clearMeldPendingTap();
    startX = e.clientX;
    startY = e.clientY;
    try { el.setPointerCapture(e.pointerId); } catch (_) { /* older browsers */ }
    clearHold();
    holdTimer = setTimeout(() => {
      holdTimer = null;
      held = true;
      secondTap = false;
      runIntent(intentNow({ longPress: true }));
    }, MELD_ZOOM_HOLD_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (!holdTimer) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 12) clearHold();
  });
  const endPointer = (e, cancelled) => {
    meldZoom.pointerDown = false;
    const wasHeld = held;
    const wasSecond = secondTap;
    clearHold();
    held = false;
    secondTap = false;
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (cancelled || wasHeld) return;
    finishTap(wasSecond);
  };
  el.addEventListener('pointerup', (e) => endPointer(e, false));
  el.addEventListener('pointercancel', (e) => endPointer(e, true));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('dblclick', (e) => { e.preventDefault(); e.stopPropagation(); });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    finishTap(meldTapIsDouble(meldIndex));
  });
}

function renderFelt(v, cm, lo) {
  const felt = $('felt-melds');
  const table = $('table');
  if (!felt || !('innerHTML' in felt)) return;
  const show = !!cm || !!lo;
  felt.classList.toggle('hidden', !show);
  table.classList.toggle('melds-mode', show);
  if (!show) { felt.innerHTML = ''; felt.dataset.key = ''; meldZoom.groups = null; closeMeldZoom(); return; }
  const me = (v.opponents || []).find((o) => o.isYou);
  const mySeat = me ? me.seat : null;
  let groups;
  if (cm) {
    const byId = new Map(v.yourHand.map((c) => [c.id, c]));
    groups = cm.groups.map((ids) => ({
      cards: ids.map((id) => byId.get(id)).filter(Boolean),
      owner: mySeat,
      onCard: cm.arrange ? (card) => arrangeTap(card.id) : null,
    }));
    meldZoom.groups = null;
    closeMeldZoom();
  } else {
    const myTurn = !!lo.isYourTurn && !lo.done;
    // R42: the closer's melds after a -10 close are locked (no attaching).
    groups = (lo.table || []).map((m, i) => {
      const locked = Array.isArray(lo.locked) && !!lo.locked[i];
      return {
        cards: m,
        owner: Array.isArray(lo.owners) ? lo.owners[i] : lo.closerIndex,
        locked,
        inspect: true,
        canAttach: myTurn && !locked && lo.allowLayoffs !== false,
      };
    });
    meldZoom.groups = groups;
    meldZoom.view = v;
  }
  const key = (cm ? 'cm|' : 'lo|') + lang + '|' + groups.map((g) => `${g.owner}:${g.canAttach ? 1 : 0}${g.inspect ? 'Z' : ''}${g.locked ? 'L' : ''}:${g.cards.map((c) => c.id).join(',')}`).join('|');
  if (felt.dataset.key === key) { syncMeldZoom(v, lo); return; }
  felt.dataset.key = key;
  felt.innerHTML = '';
  if (!groups.length && !(cm && cm.arrange)) {
    const ph = document.createElement('div');
    ph.className = 'felt-empty';
    ph.textContent = t('makeMeld') + ' …';
    felt.appendChild(ph);
  }
  groups.forEach((g, i) => {
    const d = document.createElement('div');
    d.className = 'felt-meld' + (g.canAttach || g.onCard || g.inspect ? ' tappable' : '') + (g.inspect ? ' inspectable' : '') + (g.owner === mySeat ? ' mine' : '') + (g.locked ? ' locked' : '');
    if (g.locked) d.title = t('meldLocked');
    d.dataset.meldIndex = String(i);
    if (g.inspect) {
      d.tabIndex = 0;
      d.setAttribute('role', 'button');
    }
    const owner = (v.opponents || []).find((o) => o.seat === g.owner);
    const who = document.createElement('div');
    who.className = 'fm-owner';
    who.textContent = `${g.locked ? '🔒 ' : ''}${g.owner === mySeat ? '★ ' : ''}${(owner ? dn(owner) : '')}`;
    const cards = document.createElement('div');
    cards.className = 'fm-cards';
    for (const c of g.cards) {
      const span = document.createElement('span');
      span.className = `fm-card ${faceClass(c)}` + (g.onCard ? ' tappable' : '');
      span.innerHTML = cardFaceHtml(c, { compact: true });
      if (g.onCard) span.onclick = (e) => { e.stopPropagation(); g.onCard(c); };
      cards.appendChild(span);
    }
    d.appendChild(who);
    d.appendChild(cards);
    if (g.inspect) bindMeldInspect(d, i, g);
    felt.appendChild(d);
  });
  fitFelt(felt);
  syncMeldZoom(v, lo);
}

// Shrink the felt cards until every meld fits inside the felt area (no scroll).
// (Centred content can spill past the top edge, which scrollHeight does not
// report, so each meld's box is checked against the felt's box. A meld should
// not sit under an opponent's seat either.)
function fitFelt(felt) {
  if (!felt || felt.classList.contains('hidden') || !felt.style) return;
  const seats = [...document.querySelectorAll('#opponents .seat')].map((e) => e.getBoundingClientRect());
  const hits = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  const spills = () => {
    const f = felt.getBoundingClientRect();
    if (felt.scrollHeight > felt.clientHeight + 1 || felt.scrollWidth > felt.clientWidth + 1) return true;
    return [...felt.children].some((ch) => {
      const b = ch.getBoundingClientRect();
      if (b.top < f.top - 0.5 || b.bottom > f.bottom + 0.5 || b.left < f.left - 0.5 || b.right > f.right + 0.5) return true;
      return seats.some((st) => hits(b, st));
    });
  };
  let w = 58;
  felt.style.setProperty('--fm-w', w + 'px');
  while (w > 12 && spills()) {
    w -= 2;
    felt.style.setProperty('--fm-w', w + 'px');
  }
}
window.addEventListener('resize', () => fitFelt(document.getElementById('felt-melds')));

// Lay-off tap-to-attach: one selected card + tap a table meld.
function attachTo(meldIndex) {
  // Only after a wrong tap (no standing lay-off instructions, Oct 29, 2026).
  if (state.selected.size !== 1) {
    state.layoffMsg = { text: t('attachHelp'), until: Date.now() + 4000 };
    $('layoff-status').textContent = t('attachHelp');
    return;
  }
  doLayoffAction('attach', { cardId: [...state.selected][0], meldIndex });
}

// Dec 29, 2026 (Dannel): a false-close hand stays face up for the whole false-close
// beat (beats/false-close-01.m4a, 11.5 s), even if the table moves on sooner.
const FALSE_CLOSE_SHOW_MS = 11500;
function falseCloseShown(v) {
  const now = Date.now();
  if (v.falseClose) {
    const key = (state.code || '') + '|' + v.falseClose.seat + '|' + (v.falseClose.hand || []).map((c) => c.id).join(',');
    if (!state.fcHold || state.fcHold.key !== key) state.fcHold = { key, code: state.code, fc: v.falseClose, until: now + FALSE_CLOSE_SHOW_MS };
    return v.falseClose;
  }
  const h = state.fcHold;
  if (!h || h.code !== state.code || now >= h.until || v.roundEnd || v.gameOver || v.phase === 'layoff') {
    state.fcHold = null;
    return null;
  }
  clearTimeout(state.fcHoldTimer);
  state.fcHoldTimer = setTimeout(() => { if (state.view) renderFalseClose(state.view); }, h.until - now + 50);
  return h.fc;
}

function renderFalseClose(v) {
  const el = $('false-close');
  if (!el || !('innerHTML' in el)) return;
  const fc = falseCloseShown(v);
  el.classList.toggle('hidden', !fc);
  if (!fc) { el.innerHTML = ''; el.dataset.key = ''; return; }
  const key = lang + '|' + fc.seat + '|' + fc.hand.map((c) => c.id).join(',');
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.innerHTML = `<span class="fc-text">${escapeHtml(dn(fc))} — ${t('falseClose')}: ${t('handShown')}</span>` +
    `<span class="fc-cards">${fc.hand.map(feltCard).join('')}</span>`;
}

// Connection / waiting / spectator banner. Shows drops, the host's wait/continue
// controls, and a spectator notice for a player who rejoined (or was continued).
function renderStatusBanner(v) {
  const el = $('status-banner');
  el.innerHTML = '';
  if (v.spectator) {
    el.classList.remove('hidden');
    el.className = 'banner spectator';
    el.textContent = v.potmTiebreak
      ? ((lang === 'es') ? 'Estás mirando el Desempate.' : 'You’re watching the Tiebreak.')
      : ((lang === 'es') ? 'Estas como espectador; vuelves en la proxima partida.' : 'You’re watching — you’ll rejoin in the next match.');
    return;
  }
  if (v.waiting) {
    el.classList.remove('hidden');
    el.className = 'banner waiting';
    const secs = v.waiting.secondsLeft;
    el.textContent = t('waitingStandIn').replace('{name}', dn(v.waiting)).replace('{s}', String(secs));
    if (v.isHost) {
      const wait = document.createElement('button');
      wait.className = 'small';
      wait.textContent = t('waitLonger');
      wait.onclick = () => apiPost('/api/room/wait');
      el.appendChild(wait);
      // Nov 29, 2026: never a spectator; the stand-in bot plays their turn now.
      const cont = document.createElement('button');
      cont.className = 'small primary';
      cont.textContent = t('standInNow');
      cont.disabled = !v.waiting.canContinue;
      cont.onclick = () => apiPost('/api/room/continue');
      el.appendChild(cont);
    }
    return;
  }
  el.classList.add('hidden');
}

// Per-room chat: only while the room/game is up; last 10 messages; cleared on
// rematch by the server (v.chat resets to []). Append only unseen messages so
// the log doesn't flicker or steal focus from the input.
function renderChat(v) {
  const box = $('chat');
  const log = $('chat-log');
  const bubble = $('chat-bubble');
  // No other humans (solo/tutorial vs bots): no chat at all (Nov 8). Older
  // servers without the flag keep the bubble.
  if (!v.started || v.chatEnabled === false) { box.classList.add('hidden'); bubble.classList.add('hidden'); $('chat-badge').classList.add('hidden'); setChatOpen(false); return; }
  box.classList.remove('hidden');
  bubble.classList.remove('hidden');
  bubble.setAttribute('aria-label', t('roomChat'));
  const msgs = v.chat || [];
  // A new room starts contracted. Messages already there are history, not unread.
  if (_chatRoom !== state.code) {
    setChatOpen(false);
    _chatUnread = 0;
    _animState.chatSeen = 0;
    log.innerHTML = '';
  }
  const fresh = _chatRoom === state.code;
  _chatRoom = state.code;
  const me = (v.opponents || []).find((o) => o.isYou);
  const myName = me ? me.name : null;
  // Reset view if the server cleared (rematch) or we rejoined a shorter log.
  if (_animState.chatSeen > msgs.length) _animState.chatSeen = 0;
  for (let i = _animState.chatSeen; i < msgs.length; i++) {
    const m = msgs[i];
    const row = document.createElement('div');
    row.className = 'chat-msg';
    row.innerHTML = `<span class="chat-name"></span><span class="chat-text"></span>`;
    row.querySelector('.chat-name').textContent = dn(m) + ': ';
    fillChatText(row.querySelector('.chat-text'), m.text);
    const mineMsg = m.name === myName;
    const mentioned = !mineMsg && handlesApi() && myHandle() && handlesApi().mentionsHandle(m.text, myHandle());
    if (mentioned) row.classList.add('chat-mentioned');
    log.appendChild(row);
    if (fresh && !chatIsOpen() && m.name !== myName) _chatUnread++;
    if (fresh && mentioned) playMentionChime();
  }
  _animState.chatSeen = msgs.length;
  // Keep at most 10 rows visible (server caps at 10 too).
  while (log.children.length > 10) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
  renderChatBadge();
  placeChatBubble();
}

// ---- Chat bubble: a round button over a free corner of the table (the felt
// is an oval, so its box corners are empty); the chat panel floats above the
// table next to it. Closed by the X, the bubble again, or Esc.
let _chatUnread = 0;
let _chatRoom = null;
function chatIsOpen() { return $('chat').classList.contains('open'); }
function renderChatBadge() {
  const badge = $('chat-badge');
  badge.textContent = _chatUnread > 9 ? '9+' : String(_chatUnread);
  badge.classList.toggle('hidden', _chatUnread === 0);
}
function setChatOpen(open) {
  const box = $('chat');
  box.classList.toggle('open', open);
  box.setAttribute('aria-hidden', open ? 'false' : 'true');
  $('chat-bubble').setAttribute('aria-expanded', open ? 'true' : 'false');
  $('chat-bubble').classList.toggle('active', open);
  if (open) {
    _chatUnread = 0;
    renderChatBadge();
    placeChatBubble();
    const log = $('chat-log');
    log.scrollTop = log.scrollHeight;
    $('chat-input').focus({ preventScroll: true });
  }
}
// Pin the bubble to the bottom-right corner of the table box (fixed, so the
// page layout is untouched); the open panel sits above it, right-aligned.
function placeChatBubble() {
  const table = $('table');
  const bubble = $('chat-bubble');
  if (!table || bubble.classList.contains('hidden')) return;
  const r = table.getBoundingClientRect();
  if (!r.width) return;
  const root = document.documentElement.style;
  root.setProperty('--cb-right', Math.max(4, Math.round(window.innerWidth - r.right + 6)) + 'px');
  root.setProperty('--cb-bottom', Math.max(4, Math.round(window.innerHeight - r.bottom + 6)) + 'px');
}
window.addEventListener('resize', placeChatBubble);
if (window.ResizeObserver) new ResizeObserver(placeChatBubble).observe($('table'));
$('chat-bubble').addEventListener('click', () => setChatOpen(!chatIsOpen()));
$('btn-chat-close').addEventListener('click', () => setChatOpen(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chatIsOpen()) setChatOpen(false); });
(function bindMeldZoomUi() {
  const box = document.getElementById('meld-zoom');
  if (!box) return;
  const dismiss = (e) => {
    if (!meldZoom.open || !meldZoom.armed) return;
    if (e) { e.preventDefault(); e.stopPropagation(); }
    closeMeldZoom();
  };
  const backdrop = document.getElementById('meld-zoom-backdrop');
  const panel = document.getElementById('meld-zoom-panel');
  const closeBtn = document.getElementById('meld-zoom-close');
  if (backdrop) backdrop.addEventListener('click', dismiss);
  if (panel) panel.addEventListener('click', dismiss);
  if (closeBtn) closeBtn.addEventListener('click', dismiss);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && meldZoom.open) {
      e.preventDefault();
      e.stopPropagation();
      closeMeldZoom();
    }
  }, true);
})();

// Seat index -> player name, for the whose-turn marker. `lobby` is
// players.map(...) on the server, so its index IS the seat.
function seatName(seat) {
  const l = state.view && state.view.lobby;
  if (!l || seat == null || !l[seat]) return '';
  return l[seat] ? dn(l[seat]) : '';
}

// The winner is a raw name; show it as others see that player (R59).
function winnerShown(v) {
  const p = (v.scoreboard || []).find((x) => x.name === v.winner) || (v.opponents || []).find((x) => x.name === v.winner);
  return p ? dn(p) : (v.winner || '');
}

// Phones in portrait (narrow) or landscape (short): compact seat arc.
const COMPACT_MQ = '(max-width: 640px), (orientation: landscape) and (max-height: 500px)';
// iPad/tablet landscape (Dec 13, 2026, Dannel): your seat moves to the right
// rim, facing the hand, so every opponent's angle turns by -90 degrees too
// (your left stays the next player). Same query as the CSS block.
const SIDE_SEAT_MQ = '(orientation: landscape) and (min-width: 760px) and (max-width: 1440px) and (min-height: 520px) and (min-aspect-ratio: 1.15/1)';

// ---- Table layout (seats around the round felt) ----
// Seat angle (degrees, 0 = right, 90 = near/bottom, 270 = far/top) for opponent
// i of n. Opponents fill the far half of the rim, clockwise from your left, so
// the next player to act sits on your left. The spread widens with the count
// so 1-6 opponents (2-7 players) never crowd each other.
function seatAngle(i, n, maxSpan = 160) {
  if (n <= 1) return 270;
  // 2-3 opponents were bunched at the top (50°/100°). Give them more of the
  // rim; a full table still caps at maxSpan so end seats stay clear of you.
  const raw = n <= 2 ? 110 : n <= 3 ? 130 : 52 * (n - 1);
  const span = Math.min(maxSpan, raw);
  return 270 - span / 2 + (span * i) / (n - 1);
}

// Is this seat in the middle of closing (close mode / laying its closing
// melds)? From the server (a human in close mode) or the replay (a bot's close).
function isClosingSeat(v, o) {
  if (!v || !o || o.isYou || v.gameOver) return false;
  return v.closingSeat === o.seat || !!o.closing;
}

// Tell the server when we enter or leave close mode, so the other players see
// the "Closing…" marker on our seat. Sent only when the state changes.
function syncCloseIntent() {
  const closing = !!state.closeMode;
  if (state.closeIntentSent === closing || !state.code) return;
  state.closeIntentSent = closing;
  try {
    postJson('/api/close-intent', { code: state.code, seat: state.seatId, closing }).catch(() => {});
  } catch (_) { /* best effort: the marker is cosmetic */ }
}

// Dec 9 (Dannel): a signed-in player's level, under their name. Guests and
// bots have no level (null), so nothing shows for them.

let openBotCardData = null;
function closeBotCard() {
  openBotCardData = null;
  const el = document.getElementById("bot-card-pop");
  if (el) el.remove();
}
function openBotCard(card) {
  if (!card) return;
  if (openBotCardData && openBotCardData.name === card.name) { closeBotCard(); return; }
  closeBotCard();
  openBotCardData = card;
  const host = document.getElementById("table") || document.body;
  const pop = document.createElement("div");
  pop.id = "bot-card-pop";
  pop.className = "bot-card-pop";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", card.name || "Bot");
  const bio = card.bio ? (card.bio[lang] || card.bio.en || "") : "";
  const rec = t("botCardRecord").replace("{g}", String(card.games || 0)).replace("{w}", String(card.wins || 0));
  const lv = t("levelTag").replace("{n}", String(card.level || 0));
  const mark = card.emoji || String(card.name || "?").replace(/\.Bot$/i, "").slice(0, 1);
  pop.innerHTML =
    "<button type=\"button\" class=\"bot-card-x\" aria-label=\"" + escapeHtml(t("botCardClose")) + "\">×</button>" +
    "<div class=\"bot-card-head\"><span class=\"bot-avatar\" style=\"background:" + escapeHtml(card.color || "#7c4dff") + "\">" + escapeHtml(mark) + "</span>" +
    "<div><div class=\"bot-card-name\">" + escapeHtml(card.name || "") + "</div>" +
    "<div class=\"bot-card-meta bot-card-level\">" + escapeHtml(lv) + " · " + escapeHtml(rec) + "</div></div></div>" +
    (bio ? "<p class=\"bot-card-bio\">" + escapeHtml(bio) + "</p>" : "");
  pop.addEventListener("click", (ev) => ev.stopPropagation());
  const x = pop.querySelector(".bot-card-x");
  if (x) x.addEventListener("click", closeBotCard);
  host.appendChild(pop);
}
if (typeof document !== "undefined") {
  document.addEventListener("click", () => { if (openBotCardData) closeBotCard(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && openBotCardData) closeBotCard(); });
}

// Horizontal coloured-background level card badges (Dec 27, 2026, Dannel locked Version 2).
// Jan 1, 2027 (Dannel): 25-level colour bands. Level 0 stays the transparent outline (#149).
// 1-24 Bastos (green), 25-49 Copas (red), 50-74 Espadas (blue), 75-99 Oros (gold), 100+ Chinchon.
function levelBadgeBand(level) {
  const n = Math.max(0, Math.floor(Number(level) || 0));
  if (n < 25) return { band: 'bastos', fill: '#025b28', stroke: '#f4f1ea', outerW: 1.8, rim: true, dbl: false, dots: false };
  if (n < 50) return { band: 'copas', fill: '#6e0006', stroke: '#f4f1ea', outerW: 1.8, rim: false, dbl: true, dots: false };
  if (n < 75) return { band: 'espadas', fill: '#002e72', stroke: '#f4f1ea', outerW: 1.8, rim: false, dbl: true, dots: true };
  if (n < 100) return { band: 'oros', fill: '#735308', stroke: '#f4f1ea', outerW: 1.8, rim: false, dbl: true, dots: true };
  return { band: 'chinchon', fill: '#1a1d24', stroke: '#F4BE37', outerW: 2.2, rim: false, dbl: true, dots: true };
}
function levelBadgeSvg(level, opts) {
  const n = Math.max(0, Math.floor(Number(level) || 0));
  const s = String(n);
  const b = levelBadgeBand(n);
  const large = !!(opts && opts.large);
  const crown = !!(opts && opts.crown);
  // The reigning winner's badge is the crown itself. Level 0 transparency does not apply.
  if (crown) {
    const fs = s.length <= 1 ? 22 : s.length === 2 ? 18 : 15;
    const cls = `level-badge-svg level-badge-crown${large ? ' level-badge-lg' : ''}`;
    return `<svg class="${cls}" viewBox="0 0 96 60" width="${large ? 96 : 38}" height="${large ? 60 : 24}" aria-hidden="true">` +
      `<path class="golden-crown-badge" d="M8 50 L8 28 L22 40 L36 14 L48 34 L60 14 L74 40 L88 28 L88 50 Z" fill="#F4BE37" stroke="#8a6410" stroke-width="2.2" stroke-linejoin="round"/>` +
      `<rect x="10" y="46" width="76" height="10" rx="2" fill="#C9951E" stroke="#8a6410" stroke-width="1.6"/>` +
      `<text x="48" y="36" text-anchor="middle" dominant-baseline="central" fill="#111317" font-family="'Baloo 2', sans-serif" font-weight="800" font-size="${fs}">${s}</text>` +
      `</svg>`;
  }
  const fs = s.length <= 1 ? 36 : s.length === 2 ? 34 : s.length === 3 ? 29 : 23;
  // Dec 31, 2026 (Dannel): the level 0 badge is transparent, only its outline and number show.
  const medal = opts && (opts.medal === 'silver' || opts.medal === 'bronze') ? opts.medal : '';
  const zero = n === 0;
  const medalStroke = medal === 'silver' ? (zero ? '#e4e7ec' : '#8d939e') : medal === 'bronze' ? (zero ? '#e0a36a' : '#8a5a32') : '';
  const fill = medal === 'silver' ? '#e4e7ec' : medal === 'bronze' ? '#e0a36a' : b.fill;
  const ink = medal ? (zero ? medalStroke : '#111317') : b.stroke;
  const stroke = medal ? medalStroke : b.stroke;
  const bg = zero ? '' : (b.rim && !medal)
    ? `<rect x="1" y="1" width="94" height="58" rx="10" fill="#f4f1ea"/><rect x="2.6" y="2.6" width="90.8" height="54.8" rx="8.6" fill="${fill}"/>`
    : `<rect x="2" y="2" width="92" height="56" rx="9" fill="${fill}"/>`;
  const inner = (!medal && b.dbl)
    ? `<rect x="10.5" y="10.5" width="75" height="39" rx="3.5" fill="none" stroke="${ink}" stroke-width="1"/>`
    : '';
  const dots = (!medal && b.dots)
    ? `<circle cx="15.5" cy="15.5" r="1.8" fill="${ink}"/><circle cx="15.5" cy="44.5" r="1.8" fill="${ink}"/><circle cx="80.5" cy="15.5" r="1.8" fill="${ink}"/><circle cx="80.5" cy="44.5" r="1.8" fill="${ink}"/>`
    : '';
  const cls = `level-badge-svg level-badge-${b.band}${zero ? ' level-badge-zero' : ''}${large ? ' level-badge-lg' : ''}${medal ? ' level-badge-' + medal : ''}`;
  return `<svg class="${cls}" viewBox="0 0 96 60" width="${large ? 96 : 38}" height="${large ? 60 : 24}" aria-hidden="true">` +
    bg +
    `<rect x="7" y="7" width="82" height="46" rx="5.5" fill="none" stroke="${stroke}" stroke-width="${medal ? 2.4 : b.outerW}"/>` +
    inner + dots +
    `<text x="48" y="31.5" text-anchor="middle" dominant-baseline="central" fill="${ink}" font-family="'Baloo 2', sans-serif" font-weight="800" font-size="${fs}">${s}</text>` +
    `</svg>`;
}
function wearsGoldenCrown(accountId) {
  return !!(accountId && typeof state !== 'undefined' && state && state.goldenCrownAccountId && accountId === state.goldenCrownAccountId);
}
function noteGoldenCrown(id) {
  if (id !== undefined) state.goldenCrownAccountId = id || null;
}
function notePodium(payload) {
  if (!payload) return;
  if (payload.goldenCrownAccountId !== undefined) noteGoldenCrown(payload.goldenCrownAccountId);
  if (payload.silverBadgeAccountId !== undefined) state.silverBadgeAccountId = payload.silverBadgeAccountId || null;
  if (payload.bronzeBadgeAccountId !== undefined) state.bronzeBadgeAccountId = payload.bronzeBadgeAccountId || null;
  if (payload.podium) {
    noteGoldenCrown(payload.podium.first || null);
    state.silverBadgeAccountId = payload.podium.second || null;
    state.bronzeBadgeAccountId = payload.podium.third || null;
  }
}
function podiumMedalOf(accountId, hinted) {
  if (hinted === 'silver' || hinted === 'bronze') return hinted;
  if (!accountId || typeof state === 'undefined' || !state) return '';
  if (accountId === state.silverBadgeAccountId) return 'silver';
  if (accountId === state.bronzeBadgeAccountId) return 'bronze';
  return '';
}
function levelAriaLabel(level, crown, medal) {
  const base = `${t('levelWord')} ${Math.max(0, Math.floor(Number(level) || 0))}`;
  if (crown) return `${t('goldenCrownAria')}, ${base}`;
  if (medal === 'silver') return `${base}. ${t('silverBadgeAria')}`;
  if (medal === 'bronze') return `${base}. ${t('bronzeBadgeAria')}`;
  return base;
}
function seatLevelHtml(o, tag) {
  if (!o || o.level == null) return '';
  const crown = !!(o.goldenCrown || wearsGoldenCrown(o.accountId));
  const medal = crown ? '' : podiumMedalOf(o.accountId, o.podiumMedal);
  const label = escapeHtml(levelAriaLabel(o.level, crown, medal));
  return `<${tag} class="seat-level" aria-label="${label}" title="${label}">${levelBadgeSvg(o.level, { crown, medal })}</${tag}>`;
}
function renderFeltRules(v) {
  const el = $('felt-rules');
  if (!el || !('textContent' in el)) return;
  const mode = v && v.gameMode;
  const key = mode === 'minus10' ? 'feltRulesMinus10' : mode === 'chinchon' ? 'feltRulesChinchon' : mode === 'oneKillerRound' ? 'feltRulesKiller' : mode === 'smokingBreak' ? 'feltRulesSmokingBreak' : '';
  // Shuffled Play prints its own felt readout; keep that lettering uncluttered.
  el.classList.toggle('hidden', !key || !!(v && v.shuffledPlay));
  el.textContent = key && !(v && v.shuffledPlay) ? t(key) : '';
}
function renderShuffledFelt(v) {
  const el = $('shuffled-felt-readout');
  if (!el) return;
  if (!v || !v.shuffledPlay) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  const board = Array.isArray(v.scoreboard) ? v.scoreboard : [];
  const live = board.filter((p) => p && !p.isBot).length;
  const bots = board.filter((p) => p && p.isBot).length;
  const modeKey = v.gameMode === 'minus10' ? 'shuffledFeltModeMinus10' : v.gameMode === 'chinchon' ? 'shuffledFeltModeChinchon' : 'shuffledFeltModeClassic';
  const win = Number.isInteger(v.xpToWin) ? v.xpToWin : v.winXp;
  const out = Number.isInteger(v.eliminationScore) ? v.eliminationScore : '';
  // Dec 31, 2026 (Dannel): just the rolled rules, no table name and no bot level.
  const lines = [
    deckNameOf(v.cardDeck),
    t(modeKey),
    t('shuffledFeltLive').replace('{h}', String(live)).replace('{b}', String(bots)).replace(' · ', ', '),
    t('shuffledFeltOut').replace('{n}', String(out)),
    t('xpToWin').replace('{n}', String(win == null ? '' : win)),
  ];
  if (!v.potmTiebreak) lines.push(t('shuffledFeltAbandon'));
  el.innerHTML = lines.map((line) => '<span>' + escapeHtml(line) + '</span>').join('');
  el.classList.remove('hidden');
}

// Win XP for this table, from the server award amounts (never coins).
function isGuestSoloTable(v) {
  if (state.account) return false;
  if (!v) return false;
  if (v.mode === 'solo') return true;
  return Array.isArray(v.players) && v.players.length > 0 && v.players.filter((p) => !p.bot).length <= 1;
}
function renderXpToWin(v) {
  const el = $('xp-to-win');
  if (!el || !('textContent' in el)) return;
  const n = v && Number.isInteger(v.xpToWin) ? v.xpToWin : null;
  el.classList.remove('hidden');
  if ((v && (v.gameMode === 'oneKillerRound' || v.gameMode === 'poker')) || isGuestSoloTable(v)) {
    el.textContent = '';
    el.classList.add('hidden');
    return;
  }
  el.textContent = n == null ? '' : t('xpToWin').replace('{n}', String(n));
}
function renderModeBanner(v) {
  const el = $('mode-banner');
  if (!el) return;
  const on = !!(v && v.gameMode === 'smokingBreak' && !v.shuffledPlay);
  el.classList.toggle('hidden', !on);
  el.textContent = on ? t('smokingBreakBanner') : '';
}
function turnClockSecondsLeft(v) {
  return window.__tableTurnClockSeconds(v, Date.now());
}
function tableBusyAnimating() {
  if (state.shadow || state.watchPlaying || state.shuffleGate) return true;
  if (typeof document === 'undefined') return false;
  const table = document.getElementById('table');
  if (table && table.classList && table.classList.contains('dealing')) return true;
  const hand = document.getElementById('hand');
  if (hand && hand.classList && hand.classList.contains('deal-anim')) return true;
  return false;
}
function turnClockClientReady(live) {
  return window.__turnClockClientReady(live || state.view, tableBusyAnimating());
}
function tableTurnClockSeatEl(live) {
  if (!live || live.turnSeat == null) return null;
  return seatEl(live.turnSeat);
}
function tableClockRectsOverlap(a, b, pad) {
  const p = pad || 0;
  return !(a.right <= b.left + p || b.right <= a.left + p || a.bottom <= b.top + p || b.bottom <= a.top + p);
}
function placeTableTurnClock(live) {
  const el = typeof document !== 'undefined' ? document.getElementById('table-turn-clock') : null;
  const table = typeof document !== 'undefined' ? document.getElementById('table') : null;
  if (!el || !table || !el.style || el.classList.contains('hidden')) return;
  const view = live || state.view;
  const seat = tableTurnClockSeatEl(view);
  if (!seat || !seat.getBoundingClientRect || !table.getBoundingClientRect) return;
  const tr = table.getBoundingClientRect();
  const sr = seat.getBoundingClientRect();
  if (!tr.width || !sr.width) return;
  const size = el.offsetWidth || 48;
  const gap = 6;
  const scx = sr.left + sr.width / 2;
  const scy = sr.top + sr.height / 2;
  const tcx = tr.left + tr.width / 2;
  const tcy = tr.top + tr.height / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;
  const len = Math.hypot(dx, dy) || 1;
  // Prefer directly above the active seat badge. If that leaves the table or
  // would cover a pile or another seat, step inward toward the felt centre.
  const aboveY = sr.top - gap - size / 2;
  const candidates = [
    { x: scx, y: aboveY },
    { x: scx + size * 0.7, y: aboveY },
    { x: scx - size * 0.7, y: aboveY },
    { x: scx + (dx / len) * (Math.max(sr.width, sr.height) / 2 + gap + size / 2), y: scy + (dy / len) * (Math.max(sr.width, sr.height) / 2 + gap + size / 2) },
    { x: scx, y: sr.bottom + gap + size / 2 },
  ];
  const blockers = [];
  const addBlock = (node) => {
    if (!node || node === seat || !node.getBoundingClientRect) return;
    const r = node.getBoundingClientRect();
    if (r.width && r.height) blockers.push(r);
  };
  addBlock(document.querySelector('#stock .card-back.top') || document.getElementById('stock'));
  addBlock(document.getElementById('discard-top') || document.getElementById('discard'));
  document.querySelectorAll('#opponents .seat, #me-seat').forEach(addBlock);
  const fits = (c) => {
    const r = { left: c.x - size / 2, right: c.x + size / 2, top: c.y - size / 2, bottom: c.y + size / 2 };
    if (r.left < tr.left + 2 || r.right > tr.right - 2 || r.top < tr.top + 2 || r.bottom > tr.bottom - 2) return false;
    if (tableClockRectsOverlap(r, sr, 1)) return false;
    return !blockers.some((b) => tableClockRectsOverlap(r, b, 2));
  };
  const pick = candidates.find(fits) || candidates[0];
  el.style.left = `${Math.round(pick.x - tr.left)}px`;
  el.style.top = `${Math.round(pick.y - tr.top)}px`;
  el.dataset.seat = view && view.turnSeat != null ? String(view.turnSeat) : '';
}
function renderTableTurnClock(v) {
  const el = typeof document !== 'undefined' ? document.getElementById('table-turn-clock') : null;
  if (!el) return;
  const live = v || state.view;
  const show = window.__tableTurnClockShouldShow(live, tableBusyAnimating());
  el.classList.toggle('hidden', !show);
  el.classList.toggle('paused', !!(show && live && live.paused));
  const num = el.querySelector ? el.querySelector('.table-turn-clock-num') : null;
  if (!show) {
    el.classList.remove('hot');
    if (num) num.textContent = '';
    if (el.style && el.style.setProperty) el.style.setProperty('--clock-frac', '0');
    return;
  }
  const left = turnClockSecondsLeft(live);
  if (num) num.textContent = left == null ? '' : String(left);
  const frac = window.__tableTurnClockFrac(live, Date.now());
  if (el.style && el.style.setProperty) el.style.setProperty('--clock-frac', String(frac == null ? 0 : frac));
  el.classList.toggle('hot', left != null && left <= 5);
  placeTableTurnClock(live);
}
function renderTurnClock(v) {
  const live = v || state.view;
  renderTableTurnClock(live);
  const el = $('turn-clock');
  if (!el) return;
  const show = window.__turnClockShouldShow(live, tableBusyAnimating());
  el.classList.toggle('hidden', !show);
  if (!show) {
    el.textContent = '';
    el.classList.remove('warn', 'hot');
    return;
  }
  const left = turnClockSecondsLeft(live);
  el.textContent = '⏱ ' + String(left) + 's';
  el.classList.toggle('warn', left <= 5 && left > 2);
  el.classList.toggle('hot', left <= 2);
}
function maybeArmTurnClock() {
  if (!turnClockClientReady(state.view)) return;
  if (state.view && Number.isFinite(state.view.turnDeadline)) return;
  if (state.turnClockArming) return;
  state.turnClockArming = true;
  Promise.resolve(poll()).finally(() => { state.turnClockArming = false; });
}
function startTurnClockTicker() {
  if (state.turnClockTimer) return;
  state.turnClockTimer = setInterval(() => {
    if (!state.view) return;
    renderTurnClock(state.view);
    maybeArmTurnClock();
  }, 250);
}

function pokerSeatHtml(o) {
  if (!o || o.chips == null) return '';
  const pills = [];
  if (o.folded) pills.push(`<span class="poker-pill">${t('pokerFolded')}</span>`);
  if (o.allIn) pills.push(`<span class="poker-pill allin">${t('pokerAllInPill')}</span>`);
  return `<div class="poker-stack">${o.chips}</div>${pills.join('')}`;
}
function renderPokerTable(v) {
  const pot = $('poker-pot');
  const bar = $('poker-actions');
  const ko = $('poker-knockout');
  const pokerView = v && v.poker;
  const on = !!(v && v.gameMode === 'poker' && pokerView);
  if (pot) {
    pot.classList.toggle('hidden', !on);
    if (on) pot.textContent = t('pokerPot').replace('{n}', String(pokerView.pot || 0));
  }
  if (ko) {
    const flash = on && Array.isArray(pokerView.knockoutFlash) && pokerView.knockoutFlash.length;
    ko.classList.toggle('hidden', !flash);
    if (flash) ko.textContent = t('pokerKnockout');
  }
  if (!bar) return;
  const needBet = on && pokerView.yourAction;
  const canRaise = on && pokerView.canMidRaise && v.isYourTurn && !pokerView.betting;
  bar.classList.toggle('hidden', !(needBet || canRaise));
  bar.innerHTML = '';
  if (!(needBet || canRaise)) return;
  const send = (action, size) => {
    postJson('/api/poker/act', { code: state.code, seat: state.seatId, action, size }).then((r) => r.json()).then((j) => {
      if (j && j.code) { state.view = j; render(); }
    }).catch(() => null);
  };
  if (needBet) {
    const legal = pokerView.legal || [];
    const labels = { check: t('pokerCheck'), call: t('pokerCall'), raise50: t('pokerRaise50'), raise100: t('pokerRaise100'), allin: t('pokerAllIn'), fold: t('pokerFold') };
    for (const act of ['check', 'call', 'raise50', 'raise100', 'allin', 'fold']) {
      if (!legal.includes(act)) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'primary';
      btn.textContent = labels[act];
      btn.onclick = () => send(act);
      bar.appendChild(btn);
    }
  } else if (canRaise) {
    const lab = document.createElement('span');
    lab.className = 'poker-raise-label';
    lab.textContent = t('pokerRaise');
    bar.appendChild(lab);
    for (const size of [50, 100, 'allin']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'primary';
      btn.textContent = size === 'allin' ? t('pokerAllIn') : ('+' + size);
      btn.onclick = () => send('midraise', size);
      bar.appendChild(btn);
    }
  }
}
function renderPokerSummary(v) {
  if (!v || v.gameMode !== 'poker' || !v.poker) return false;
  $('go-title').textContent = t('pokerRunSummary');
  const me = (v.scoreboard || []).find((p) => p.id === state.seatId) || (v.scoreboard || [])[0];
  const stack = me && me.chips != null ? me.chips : (v.poker.yourChips || 0);
  const personal = v.poker.personal || {};
  const bits = [
    `${t('pokerFinalStack')}: ${stack}`,
    personal.newPersonal ? t('pokerNewBest') : '',
    personal.newWeekly ? t('pokerNewWeekBest') : '',
    `${t('pokerHandKo')}: ${(v.poker.knockouts && me) ? (v.poker.knockouts[(v.opponents || []).findIndex((o) => o.isYou)] || 0) : 0}`,
    `${t('pokerCareerKo')}: ${personal.knockouts || v.poker.careerKnockouts || 0}`,
  ].filter(Boolean);
  $('go-winner').textContent = bits.join(' · ');
  const board = $('go-board');
  board.innerHTML = '';
  const ranked = (v.scoreboard || []).slice().sort((a, b) => (b.chips || 0) - (a.chips || 0));
  for (const p of ranked) {
    const row = document.createElement('div');
    row.className = 'go-row' + ((p.chips || 0) === (ranked[0] && ranked[0].chips) ? ' winner' : '');
    row.innerHTML = `<span class="go-name">${nameWithFlagHtml(p)}</span><span class="go-score score-badge">${p.chips || 0}</span>`;
    board.appendChild(row);
  }
  const lb = (v.poker.leaderboard && v.poker.leaderboard.entries) || [];
  const reveal = $('go-reveal');
  if (reveal) {
    reveal.innerHTML = `<h3>${t('pokerWeeklyBoard')}</h3>` + (lb.length
      ? lb.map((e) => `<div class="go-row"><span>${e.rank}. ${escapeHtml(e.name)}</span><span class="score-badge">${e.stack}</span></div>`).join('')
      : `<p class="dim">—</p>`);
  }
  $('go-eliminated').textContent = '';
  return true;
}
function renderModeBadge(v) {
  const header = $('mode-badge');
  const waiting = $('waiting-mode-badge');
  const over = $('go-mode');
  const mode = v && v.gameMode;
  const killer = mode === 'oneKillerRound';
  const pokerTable = mode === 'poker';
  const text = killer
    ? (modeLabelOf(mode) + ' · ' + t('xpToWinKiller'))
    : (pokerTable ? t(pokerHandTarget(v) === 5 ? 'pokerBadge5' : 'pokerBadge7') : '');
  const xpEl = $('xp-to-win');
  if (xpEl) xpEl.classList.toggle('hidden', !!killer || pokerTable || isGuestSoloTable(v));
  for (const el of [header, waiting, over]) {
    if (!el) continue;
    el.textContent = text;
    el.classList.toggle('hidden', !(killer || pokerTable));
  }
}

function renderTableSeats(v) {
  const wrap = $('opponents');
  if (!wrap || !Array.isArray(v.opponents)) return;
  const N = v.opponents.length;
  const me = v.opponents.find((o) => o.isYou);
  const mySeat = me ? me.seat : 0;
  const others = v.opponents
    .filter((o) => !o.isYou)
    .sort((a, b) => ((a.seat - mySeat + N) % N) - ((b.seat - mySeat + N) % N));
  const lo = v.layoff && v.layoff.phase === 'layoff' ? v.layoff : null;
  const activeSeat = v.gameOver ? null : (lo ? lo.currentSeat : v.turnSeat);
  // Mid-move: the active player has drawn and still has to discard.
  const midMove = !lo && v.phase === 'discard';
  const narrow = window.matchMedia && window.matchMedia(COMPACT_MQ).matches;
  // On a larger table, sit a little closer to the wooden rim so the seats
  // are further apart. Phones keep the tighter radius so 7-player end seats
  // stay on screen.
  const rx = narrow ? 44 : 44;
  const ry = narrow ? 39 : 42;
  wrap.innerHTML = '';
  others.forEach((o, i) => {
    // Phones: a slightly narrower arc keeps the end seats above the piles.
    const sideSeat = window.matchMedia && window.matchMedia(SIDE_SEAT_MQ).matches;
    const rad = ((seatAngle(i, others.length, narrow ? 140 : 160) - (sideSeat ? 90 : 0)) * Math.PI) / 180;
    const el = document.createElement('div');
    const turn = activeSeat != null && activeSeat === o.seat;
    el.className = 'seat opp' + (turn ? ' turn active' : '') + (turn && midMove ? ' mid-move' : '') + (o.out ? ' out' : '') + (o.exposed ? ' exposed' : '');
    el.dataset.seat = String(o.seat);
    // Round table (Nov 29, 2026): on the circle, in cqmin (1% of the
    // table's shorter side), so the seats sit on the round felt.
    el.style.left = `calc(50% + ${(rx * Math.cos(rad)).toFixed(2)}cqmin)`;
    el.style.top = `calc(50% + ${(ry * Math.sin(rad)).toFixed(2)}cqmin)`;
    const shown = Math.min(o.handCount || 0, 8);
    let fan = '';
    if (Array.isArray(o.exposedHand) && o.exposedHand.length) {
      fan = o.exposedHand.map((c) => feltCard(c)).join('');
    } else {
      for (let k = 0; k < shown; k++) {
        const off = k - (shown - 1) / 2;
        fan += `<span class="mini-back" style="left:calc(50% + ${(off * 6).toFixed(1)}px);transform:translateX(-50%) rotate(${(off * 8).toFixed(1)}deg)"></span>`;
      }
    }
    const avatar = o.botEmoji
      ? `<span class="bot-avatar" style="background:${o.botColor || '#7c4dff'}">${o.botEmoji}</span>`
      : '';
    const closing = isClosingSeat(v, o);
    if (closing) el.classList.add('closing');
    el.innerHTML =
      (closing ? `<div class="closing-badge">${t('closingBadge')}</div>` : '') +
      `<div class="seat-fan">${fan}</div>` +
      `<div class="seat-name">${avatar}${escapeHtml(dn(o))}</div>` +
      (v.gameMode === 'poker' ? '' : seatLevelHtml(o, 'div')) +
      (o.out ? `<div class="seat-count">${t('out')}</div>` : '') +
      pokerSeatHtml(o) +
      awayTagHtml(o);
    if (o.botCard) {
      el.classList.add("bot-clickable");
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      el.addEventListener("click", (ev) => { ev.stopPropagation(); openBotCard(o.botCard); });
      el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); openBotCard(o.botCard); } });
    }
    wrap.appendChild(el);
  });
  // You, at the near rim. Your own hand stays big and tappable below the table.
  const meEl = $('me-seat');
  if (meEl && meEl.classList) {
    const myTurn = activeSeat != null && activeSeat === mySeat;
    meEl.classList.toggle('turn', myTurn);
    meEl.classList.toggle('mid-move', myTurn && midMove);
    const nm = $('me-seat-name');
    if (nm) nm.textContent = me ? `★ ${dn(me)}` : '';
    const chipsEl = $('me-seat-chips');
    if (chipsEl) {
      const showChips = v.gameMode === 'poker' && me && me.chips != null;
      chipsEl.classList.toggle('hidden', !showChips);
      chipsEl.textContent = showChips ? String(me.chips) : '';
    }
    const lv = $('me-seat-level');
    if (lv) {
      if (me && me.level != null && v.gameMode !== 'poker') {
        const label = levelAriaLabel(me.level);
        const crown = !!(me.goldenCrown || wearsGoldenCrown(me.accountId));
        const medal = crown ? '' : podiumMedalOf(me.accountId, me.podiumMedal);
        lv.innerHTML = levelBadgeSvg(me.level, { crown, medal });
        const crowned = levelAriaLabel(me.level, crown, medal);
        lv.setAttribute('aria-label', crowned);
        lv.setAttribute('title', crowned);
        lv.classList.remove('hidden');
      } else {
        lv.innerHTML = '';
        lv.removeAttribute('aria-label');
        lv.removeAttribute('title');
        lv.classList.add('hidden');
      }
    }
    const area = $('your-area');
    if (area && area.classList) area.classList.toggle('my-turn', myTurn);
  }
  placeTableTurnClock(state.view);
}

// Re-place the seats when the screen turns between the side-seat layout and
// the normal one (rotating an iPad), without waiting for the next update.
(function () {
  if (!window.matchMedia) return;
  const mq = window.matchMedia(SIDE_SEAT_MQ);
  const again = () => { if (state.view && !$('game').classList.contains('hidden')) renderTableSeats(state.view); };
  if (mq.addEventListener) mq.addEventListener('change', again);
  else if (mq.addListener) mq.addListener(again);
})();

// Discard tray: the few discards under the top card, face up and overlapping
// like coins on a table (oldest left, newest right, next to the top card).
// Purely visual; only the top card (#discard) is drawable.
const TRAY_MAX = 4;
function renderDiscardTray(v) {
  const tray = $('discard-tray');
  if (!tray || !('innerHTML' in tray)) return;
  const hist = Array.isArray(v.discardHistory) ? v.discardHistory : [];
  const older = hist.slice(0, -1).slice(-TRAY_MAX);
  const key = older.map((c) => c.id).join(',');
  if (tray.dataset.key === key) return; // unchanged since the last poll
  tray.dataset.key = key;
  tray.innerHTML = older.map((c) => {
    let h = 0;
    for (const ch of String(c.id)) h = (h * 31 + ch.charCodeAt(0)) % 997;
    const tilt = (h % 13) - 6; // a little natural tilt, stable per card
    return `<div class="tray-card ${faceClass(c)}" style="--tilt:${tilt}deg">` +
      cardFaceHtml(c, { compact: true }) + '</div>';
  }).join('');
  tray.classList.toggle('empty', older.length === 0);
}

// The big whose-turn marker over the table. It has to keep working through the
// whole lay-off, where the turn comes from the lay-off ROTATION rather than
// state.turn — and where the wrap-around turn is the entire point.
function renderTurnMarker(v, mineShown, replaying) {
  const el = $('turn-marker');
  if (!el) return;
  const lo = v.layoff && v.layoff.phase === 'layoff' ? v.layoff : null;
  const inMatch = !v.gameOver && !!(lo || v.started);
  el.classList.toggle('hidden', !inMatch);
  if (!inMatch) { const b = $('turn-banner'); if (b) b.classList.remove('hidden'); return; }

  // While a replay runs, `v` is the shadow table and its lay-off is never
  // yours; outside the lay-off, mineShown already waits for the replay.
  const mine = lo ? !!lo.isYourTurn && !replaying : !!mineShown;
  el.classList.toggle('mine', mine);
  el.classList.remove('waiting-other');
  // Dec 9 (art review R4/R5): the marker says it once, with the phase, and the
  // header line under the scores hides while the marker is up.
  const banner = $('turn-banner');
  if (banner) banner.classList.add('hidden');
  // Dec 9 (Dannel): "Round over" shows once, as the scores sheet title, so
  // the marker hides during the round-over pause.
  if (v.roundEnd && !lo) {
    el.classList.add('hidden');
    return;
  }
  if (v.paused) {
    el.textContent = t('soloPausedTitle');
    el.classList.remove('mine');
    return;
  }
  if (mine) {
    const pokerBet = v.gameMode === 'poker' && v.poker && v.poker.betting;
    const ph = lo ? '' : pokerBet
      ? (lang === 'es' ? ' — Apuesta' : ' — Bet')
      : v.phase === 'draw'
      ? (lang === 'es' ? ' — Roba' : ' — Draw')
      : v.phase === 'discard' ? (lang === 'es' ? ' — Descarta' : ' — Discard') : '';
    el.textContent = t('yourTurn') + ph;
    return;
  }
  const name = (lo ? seatName(lo.currentSeat)
    : ((v.waiting && dn(v.waiting)) || (replaying ? seatName(v.turnSeat) : ''))) || '';
  el.textContent = name
    ? (lang === 'es' ? `Esperando a ${name}…` : `Waiting for ${name}…`)
    : t('waiting');  // Dec 31, 2026 (Dannel): a small spinner shows the table is working while
  // another player or bot takes their turn.
  el.classList.add('waiting-other');
}

// Render the lay-off board. `lo` is the serialized layoff view from the server.
function renderLayoff(lo) {
  $('layoff-title').textContent = lo.done ? t('gameOver') : t('layoffTitle');
  $('layoff-cards-label').textContent = t('yourCards');

  // The table melds are drawn face up on the felt (renderFelt); tap one to
  // attach the selected card, or double-tap to zoom.

  // Your remaining cards (only shown while it's your turn; otherwise hide).
  const handWrap = $('layoff-hand');
  handWrap.innerHTML = '';
  const myTurn = lo.isYourTurn && !lo.done;
  if (lo.yourRemaining) {
    for (const c of lo.yourRemaining) {
      const el = renderCardEl(c, {
        clickable: myTurn,
        onClick: () => toggleSelect(c.id),
      });
      if (state.selected.has(c.id)) el.classList.add('selected');
      handWrap.appendChild(el);
    }
  }

  // Controls.
  const layBtn = $('btn-layoff-lay');
  const readyBtn = $('btn-layoff-ready');
  const passBtn = $('btn-layoff-pass');
  layBtn.textContent = t('laySelected');
  // Dec 15, 2026 (Dannel): the lay-off goes round twice and "Not yet" is
  // gone. The one button ends your turn; on your last turn it counts you.
  // Dec 28, 2026: a 2-player hand has one pass, so yourLastTurn is already
  // true and the button is the finish label (Ready / Listo), never the
  // redundant "Done — one more round".
  readyBtn.textContent = lo.yourLastTurn === false ? t('doneRound') : t('ready');
  passBtn.textContent = t('pass');
  // Dec 9, 2026 (Dannel): with fewer than three cards nothing can be laid as a
  // meld, so Lay selected goes; a single card is still shed by tapping a meld.
  const canLayMeld = (lo.yourRemaining || []).length >= 3;
  layBtn.classList.toggle('hidden', !myTurn || !canLayMeld);
  readyBtn.classList.toggle('hidden', !myTurn);
  passBtn.classList.add('hidden');

  if (lo.done) {
    $('layoff-status').textContent = lo.scores
      ? 'Scores: ' + lo.scores.map((s) => (s == null ? '—' : (s < 0 ? s : '+' + s))).join('  ')
      : '';
  } else if (!myTurn) {
    $('layoff-status').textContent = t('waitingLayoff');
  } else if (state.layoffMsg && Date.now() < state.layoffMsg.until) {
    $('layoff-status').textContent = state.layoffMsg.text;
  } else {
    // No standing lay-off instructions (Oct 29, 2026, same as close mode in
    // 842ec5c): just the buttons; a short message only after a wrong tap.
    $('layoff-status').textContent = state.selected.size
      ? `${state.selected.size} selected`
      : '';
  }
}

function toggleSelect(id) {
  state.layoffMsg = null;
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  // Re-render just the lay-off hand to reflect selection.
  if (state.view && state.view.layoff) renderLayoff(state.view.layoff);
}

async function doLayoffAction(kind, payload) {
  const body = { code: state.code, seat: state.seatId, ...payload };
  const res = await postJson(`/api/layoff/${kind}`, body).then((r) => r.json());
  // Keep a rejection (e.g. "that card does not fit") on screen for a moment;
  // the next render would otherwise replace it straight away.
  state.layoffMsg = res.error ? { text: res.error, until: Date.now() + 4000 } : null;
  if (res.error) $('layoff-status').textContent = res.error;
  state.selected.clear();
  await poll();
}


// ----------------------------------------------------------- actions

async function doDraw(from) {
  await apiPost('/api/draw', { from });
}

// POST a JSON body. Returns the raw fetch promise, so each caller keeps its
// own response and error handling exactly as before.
function postJson(path, body) {
  return fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// Generic POST for a game or room-control action (draw, wait, continue) for
// this seat: show any server error in the status line,
// then refresh the table. `extra` adds fields after code and seat.
// One game action in flight at a time: a second tap while the first is still
// on its way used to reach the server after the phase moved on and leave
// "not the draw/discard phase" stuck under the hand (Nov 8).
let _actionBusy = false;
let _statusKey = '';
function showActionError(raw, sentKey) {
  if (window.__staleActionError(raw, sentKey, window.__statusKey(state.view))) return;
  $('status').textContent = window.__errText(raw, t);
  _statusKey = window.__statusKey(state.view);
}
async function apiPost(path, extra = {}) {
  if (_actionBusy) return;
  _actionBusy = true;
  const sentKey = window.__statusKey(state.view);
  try {
    const res = await postJson(path, { code: state.code, seat: state.seatId, ...extra }).then((r) => r.json());
    await poll();
    if (res.error) showActionError(res.error, sentKey);
  } finally { _actionBusy = false; }
}

// Per-room chat send (short gameplay notes; server caps at 10 + 160 chars).
async function sendChat() {
  const input = $('chat-input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  await postJson('/api/room/chat', { code: state.code, seat: state.seatId, text }).then((r) => r.json()).catch(() => null);
  await poll();
}
$('btn-chat-send').onclick = sendChat;
$('chat-input').addEventListener('keydown', (e) => {
  if (onMentionKey('table', e)) return;
  if (e.key === 'Enter') { e.preventDefault(); sendChat(); }
});
wireMentionInput('table');

// Discard; to close, also send the melds the player laid out (card ids, one
// array per meld). The server judges them: valid closes the round, invalid is a
// false close (R24).
async function doDiscard(card, close = false, melds = null) {
  if (_actionBusy) return;
  _actionBusy = true;
  const body = { code: state.code, seat: state.seatId, cardId: card.id, close };
  if (close && Array.isArray(melds)) body.melds = melds;
  const sentKey = window.__statusKey(state.view);
  _animState.pendingThrow = true;
  try {
    const res = await postJson('/api/discard', body).then((r) => r.json());
    // On a rejected discard the top never changes, so clear the flag now — else it
    // would leak and mis-fire the throw on the next player's (opponent's) discard.
    if (res.error) _animState.pendingThrow = false;
    await poll();
    if (res.error) showActionError(res.error, sentKey);
  } finally { _actionBusy = false; }
}

$('btn-alone-ok').onclick = async () => {
  clearInterval(state.pollTimer);
  await postJson('/api/room/leave', { code: state.code, seat: state.seatId }).catch(() => null);
  clearSeat(state.code);
  clearPlaying();
  state.code = null;
  state.seatId = null;
  state.sessionToken = null;
  state.view = null;
  state.selected.clear();
  closeMeldZoom();
  stopRedHotWaitShow(false);
  show($('lobby'));
  showLobbyMain();
  await lobbyPoll();
};
// Piles are directly tappable (the "physical game" feel). Gated to the draw
// turn inside render() via the .tappable class, but guard here too.
$('stock').onclick = () => { if (state.view && state.view.isYourTurn && state.view.phase === 'draw') doDraw('stock'); };
$('discard').onclick = () => { if (state.view && state.view.isYourTurn && state.view.phase === 'draw') doDraw('discard'); };

// ---- Lay-off controls (Slice 2) ----
// Lay selected (l): send the currently-selected cards as one meld.
$('btn-layoff-lay').onclick = () => {
  if (state.selected.size >= 3) doLayoffAction('lay', { cardIds: [...state.selected] });
  else {
    state.layoffMsg = { text: t('selectLay'), until: Date.now() + 4000 };
    $('layoff-status').textContent = t('selectLay');
  }
};
$('btn-layoff-ready').onclick = () => doLayoffAction('ready', {});
// "Not yet": stay in the lay-off rotation without being counted.
$('btn-layoff-pass').onclick = () => doLayoffAction('pass', {});

// ---- Game over (Slice 3) ----
$('btn-rematch').onclick = async () => {
  if (state.view && state.view.gameMode === 'poker' && state.view.mode === 'solo') {
    await refreshPokerStatus();
    const tickets = state.pokerStatus && Number.isFinite(state.pokerStatus.tickets) ? state.pokerStatus.tickets : 0;
    if (tickets < 1) {
      $('status').textContent = t('pokerNoTickets');
      return;
    }
    const bots = (state.view.opponents || []).filter((o) => o.isBot).length || 1;
    await createRoom('private', bots, 'solo', soloDeckChoice());
    return;
  }
  await postJson('/api/room/rematch', { code: state.code, seat: state.seatId });
  state.selected.clear();
  await poll();
};
$('btn-hold').onclick = async () => {
  await postJson('/api/room/rematch/hold', { code: state.code, seat: state.seatId });
  await poll();
};
// Points per round, oldest first, then the totals. A round's points are
// signed (+12, -10); the closer's cell carries a star.
const ROUNDS_SHOW_MS = 12000;
function signedPoints(n) {
  if (n == null) return '–';
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
}
function roundsTableHtml(v) {
  const players = v.scoreboard || [];
  const hist = Array.isArray(v.roundHistory) ? v.roundHistory : [];
  if (!hist.length) return `<div class="rounds-empty">${escapeHtml(t('roundsEmpty'))}</div>`;
  const head = `<tr><th>${escapeHtml(t('roundsCol'))}</th>${players.map((p) => `<th>${nameWithFlagHtml(p)}</th>`).join('')}</tr>`;
  const rows = hist.map((h) => `<tr><td>${h.round}</td>${players.map((p, i) => {
    const pts = h.scores ? h.scores[i] : null;
    const closer = h.closer === i;
    const cls = [closer ? 'closer' : '', pts != null && pts < 0 ? 'neg' : ''].filter(Boolean).join(' ');
    const label = closer ? ` title="${escapeHtml(t('roundsClosed'))}"` : '';
    return `<td${cls ? ` class="${cls}"` : ''}${label}>${closer ? '★ ' : ''}${escapeHtml(signedPoints(pts))}</td>`;
  }).join('')}</tr>`).join('');
  const foot = `<tr class="rounds-total"><td>${escapeHtml(t('roundsTotal'))}</td>${players.map((p) => `<td>${escapeHtml(String(p.spectator ? '–' : p.total))}</td>`).join('')}</tr>`;
  return `<div class="rounds-wrap"><table class="rounds-table"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>`;
}
let _roundsTimer = null;
function toggleRounds(force) {
  state.showRounds = typeof force === 'boolean' ? force : !state.showRounds;
  clearTimeout(_roundsTimer);
  if (state.showRounds) _roundsTimer = setTimeout(() => { state.showRounds = false; render(); }, ROUNDS_SHOW_MS);
  render();
}

// Host kick: send a player back to the lobby (all-human games only; the
// kick button is only rendered in that case). Confirm before acting.
$('scoreboard').addEventListener('click', (e) => {
  const btn = e.target.closest('.kick');
  if (!btn) { toggleRounds(); return; }
  if (!window.confirm('Kick this player out of the match?')) return;
  const target = btn.getAttribute('data-kick');
  postJson('/api/room/kick', { code: state.code, seat: state.seatId, target }).then(() => poll()).catch(() => null);
});

function renderSoloPause(v) {
  const pauseBtn = $('btn-pause-match');
  const overlay = $('solo-pause');
  const soloLive = !!(state.account && v && v.mode === 'solo' && v.started && !v.gameOver);
  pauseBtn.classList.toggle('hidden', !soloLive || !!v.paused);
  overlay.classList.toggle('hidden', !(soloLive && v.paused));
  if (soloLive && v.paused) persistSeat(state.code, state.seatId, state.sessionToken);
}
function renderPausedSoloBanner(info) {
  const banner = $('paused-solo-banner');
  if (!banner || !banner.classList) return;
  const show = !!(info && info.code && info.seatId);
  banner.classList.toggle('hidden', !show);
  banner.dataset.code = show ? info.code : '';
  banner.dataset.seatId = show ? info.seatId : '';
  const text = $('paused-solo-text');
  if (text && text.textContent !== undefined) text.textContent = t('pausedSoloBanner');
}
async function pauseSoloGame() {
  if (!state.code || !state.seatId) return;
  const res = await postJson('/api/room/pause', { code: state.code, seat: state.seatId }).then((r) => r.json()).catch(() => null);
  if (res && res.error) { showActionError(res.error); return; }
  await poll();
}
async function resumeSoloGame() {
  if (!state.code || !state.seatId) return;
  const res = await postJson('/api/room/resume', { code: state.code, seat: state.seatId }).then((r) => r.json()).catch(() => null);
  if (res && (res.gone || res.error === 'room expired')) { goToLobby(); return; }
  if (res && res.error) { showActionError(res.error); return; }
  await poll();
}
$('btn-pause-match').onclick = () => { pauseSoloGame().catch(() => null); };
$('btn-resume-match').onclick = () => { resumeSoloGame().catch(() => null); };
$('btn-pause-lobby').onclick = () => {
  persistSeat(state.code, state.seatId, state.sessionToken);
  goToLobby();
};
$('btn-resume-solo').onclick = async () => {
  const banner = $('paused-solo-banner');
  const code = banner && banner.dataset ? banner.dataset.code : '';
  const seatId = banner && banner.dataset ? banner.dataset.seatId : '';
  if (!code || !seatId) return;
  const saved = readSeat(code);
  const rec = await postJson('/api/room/reclaim', {
    code, seatId, token: saved && saved.token, lobbyToken: state.lobbyToken,
  }).then((r) => r.json().then((j) => ({ status: r.status, j }))).catch(() => null);
  if (!rec || rec.status !== 200 || !(rec.j && rec.j.ok)) {
    renderPausedSoloBanner(null);
    return;
  }
  state.code = rec.j.code;
  state.seatId = rec.j.seatId;
  state.sessionToken = rec.j.token || null;
  state.sessionSeat = rec.j.seatId;
  persistSeat(rec.j.code, rec.j.seatId, rec.j.token);
  clearInterval(lobbyTimer);
  await postJson('/api/room/resume', { code: rec.j.code, seat: rec.j.seatId }).catch(() => null);
  enterGame();
};

// Leave the current match (with confirmation) and return to the lobby.
// Anyone may leave at any time; in a 2-player game this ends the match.
$('btn-leave-match').onclick = async () => {
  const humanCount = (state.view && state.view.scoreboard)
    ? state.view.scoreboard.filter((p) => !p.isBot).length
    : 0;
  let msg = humanCount <= 2
    ? 'Leave this match? This will end the game for everyone.'
    : 'Leave this match? You’ll go back to the lobby.';
  if (state.view && state.view.shuffledPlay && state.view.started && !state.view.gameOver) {
    msg += ' ' + t('shuffledAbandonWarn');
  }
  if (!window.confirm(msg)) return;
  const res = await postJson('/api/room/leave', { code: state.code, seat: state.seatId }).then((r) => r.json()).catch(() => null);
  if (res && res.error) { alert(res.error); return; }
  // Return to the global Lobby, not the empty room-setup panel.
  clearInterval(state.pollTimer);
  clearSeat(state.code);
  clearPlaying();
  state.code = null;
  state.seatId = null;
  state.sessionToken = null;
  state.view = null;
  state.selected.clear();
  closeMeldZoom();
  stopRedHotWaitShow(false);
  goToLobby();
};
$('btn-tolobby').onclick = async () => {
  // Leave from Match Over: drop the seat, then show the XP and Level summary.
  // Mid-match Leave (btn-leave-match) still goes straight to the lobby.
  const fromMatchOver = !!(state.view && state.view.gameOver);
  const gained = fromMatchOver ? (state.view.xpGained || null) : null;
  const signedIn = !!state.account;
  await postJson('/api/room/leave', { code: state.code, seat: state.seatId }).catch(() => null);
  clearInterval(state.pollTimer);
  clearSeat(state.code);
  clearPlaying();
  state.code = null;
  state.seatId = null;
  state.sessionToken = null;
  state.view = null;
  state.selected.clear();
  closeMeldZoom();
  stopRedHotWaitShow(false);
  if (!fromMatchOver) {
    goToLobby();
    return;
  }
  const me = await refreshAccount().catch(() => null);
  postMatchSummary = {
    gained,
    signedIn: !!(me && me.signedIn) || signedIn,
    account: (me && me.account) || state.account || null,
  };
  renderPostMatchSummary();
  show($('postmatch-xp'));
};

// Inject isWild / cardValue from the server's cards module via a tiny endpoint
// is overkill; we replicate the simple rules: wild = rank 1 suit Oros; value
// 1-7 face, 10/11/12 worth 10, the wild worth 0 (R38).
window.__isWild = (c) => c.suit === 'Oros' && c.rank === 1;
window.__cardVal = (c) => (c.suit === 'Oros' && c.rank === 1 ? 0 : c.rank <= 7 ? c.rank : 10);

// ----------------------------------------------------------- global lobby
// The new landing screen. Anyone enters with a name, sees who's present and a
// general chat (the Active matches panel was removed on Nov 29, 2026). From here they create or join a room.

function persistLobby(token, name) {
  try { localStorage.setItem('chinchonLobby', JSON.stringify({ token, name })); } catch { /* ignore */ }
}
function loadLobby() {
  try { return JSON.parse(localStorage.getItem('chinchonLobby') || 'null'); } catch { return null; }
}
function clearLobby() { try { localStorage.removeItem('chinchonLobby'); } catch { /* ignore */ } }

let lobbyTimer = null;
let lobbyChatSeen = 0;

let enteringLobby = false;

function showLobbyMain() {
  const main = $('lobby-main');
  if (!main) return;
  main.classList.remove('hidden');
  main.scrollTop = 0;
}

async function enterLobby() {
  if (enteringLobby) return;
  enteringLobby = true;
  const rawName = state.account ? String(state.account.name || '') : $('lobby-name').value.trim();
  const name = rawName.replace(/^@/, '').trim();
  if (!name) { $('lobby-name').focus(); enteringLobby = false; return; }
  $('btn-lobby-enter').disabled = true;
  // This device's earlier entry, if any, so the server replaces it (no "Dannel2").
  const prev = state.lobbyToken || (loadLobby() || {}).token || undefined;
  const res = await postJson('/api/lobby/enter', { name, build: PAGE_BUILD, prev }).then((r) => r.json()).catch(() => null);
  $('btn-lobby-enter').disabled = false;
  enteringLobby = false;
  if (!res || res.error) {
    $('lobby-msg').textContent = res && res.error === 'name-registered' ? t('nameRegistered')
      : serverMsg(res) || 'Couldn’t enter the lobby. Try again.';
    return;
  }
  state.lobbyToken = res.token;
  state.lobbyName = res.name;
  persistLobby(res.token, res.name);
  // Came in on a room link: the name was the gate; now go to that room.
  if (state.linkRoom) {
    const code = state.linkRoom;
    state.linkRoom = null;
    $('lobby-enter').classList.add('hidden');
    $('lobby-name').value = state.account ? ('@' + String(state.account.handle || state.account.name || '').replace(/^@/, '')) : res.name;
    joinByCode(code);
    return;
  }
  $('lobby-enter').classList.add('hidden');
  showLobbyMain();
  applyLang(); // translate the lobby strings to the chosen language
  $('lobby-name').value = state.account ? ('@' + String(state.account.handle || state.account.name || '').replace(/^@/, '')) : res.name;
  lobbyChatSeen = 0;
  lobbyChatUnread = 0;
  lobbyChatPrimed = false;
  setLobbyChatOpen(false, { focus: false });
  await lobbyPoll();
  startLobbyPolling();
}

// ----------------------------------------------------------- Quick Play (Dec 20, 2026)
// The lobby table cards are gone. Anyone in the lobby — guest or Premier Pass
// All-access member — taps Quick Play to fill an open seat at a hosted table.
// Multiplayer stays beside it so a host can still open a table.
var tableView = null; // kept so lobbyDelay() and older poll tests stay stable
var LT_CAPS = [2, 3, 4, 7, 6, 5]; // keep equal to TABLE_CAPS in src/lobby-table.js
let quickPlayBusy = false;
let quickPlayOpenSeats = 0;
function renderQuickPlay(tv) {
  if (tv && typeof tv.openHostedSeats === 'number') quickPlayOpenSeats = tv.openHostedSeats;
  const open = $('quick-play-open');
  if (!open) return;
  if (quickPlayOpenSeats > 0) {
    open.textContent = t('quickPlayOpen').replace('{n}', String(quickPlayOpenSeats));
    open.classList.remove('hidden');
  } else {
    open.textContent = '';
    open.classList.add('hidden');
  }
}
function enterQuickPlayRoom(code, seatId, token) {
  clearInterval(lobbyTimer);
  state.code = code;
  state.seatId = seatId;
  state.sessionToken = token || null;
  persistSeat(code, seatId, token);
  show($('lobby'));
  $('room-code').textContent = code;
  const seatEl = $('room-seatid');
  if (seatEl && seatId) seatEl.textContent = 'SeatID: ' + seatId.slice(-3);
  showWaitingView();
  wireHostStart();
  watchRoom().catch(() => null);
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(watchRoom, 1500);
}
const MATCHMAKING_MIN_MS = 5000;
const MATCHMAKING_MAX_MS = 10000;
const MATCHMAKING_POLL_MS = 2000;
function showMatchmakingTransition(displayLabel) {
  const wrap = $('guest-transition');
  if (!wrap) return;
  const nameEl = $('guest-transition-name');
  if (nameEl) nameEl.textContent = displayLabel || '';
  const statusEl = $('guest-transition-status');
  if (statusEl) statusEl.textContent = t('guestFindingTable');
  wrap.classList.remove('hidden', 'is-running');
  void wrap.offsetWidth;
  wrap.classList.add('is-running');
}
function hideMatchmakingTransition() {
  const wrap = $('guest-transition');
  if (!wrap) return;
  wrap.classList.remove('is-running');
  wrap.classList.add('hidden');
}
function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}
async function tapQuickPlay(opts) {
  if (quickPlayBusy) return;
  if (!state.lobbyToken) { $('lobby-name').focus(); return; }
  primeRedHotWaitAudio(); // Quick Play can fill a Red Table; unlock during this tap
  quickPlayBusy = true;
  const btn = $('btn-quick-play');
  if (btn) btn.disabled = true;
  $('quick-play-msg').textContent = '';
  const label = (opts && opts.displayLabel) || (state.account ? state.account.name : (state.lobbyName ? ('Guest' + state.lobbyName) : ''));
  const startedAt = (opts && opts.startedAt) || Date.now();
  if (!(opts && opts.transitionShown)) showMatchmakingTransition(label);
  try {
    let matched = null;
    while (!matched) {
      const res = await postJson('/api/lobby/quick-play', { token: state.lobbyToken, name: state.lobbyName, multiplayerOnly: true }).then((r) => r.json()).catch(() => null);
      if (res && res.ok && res.code && res.seatId) {
        matched = res;
        if ($('guest-transition-status')) $('guest-transition-status').textContent = t('guestPlayerFound');
        break;
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed >= MATCHMAKING_MAX_MS) break;
      await sleepMs(Math.min(MATCHMAKING_POLL_MS, MATCHMAKING_MAX_MS - elapsed));
    }
    if (matched) {
      const remainMin = MATCHMAKING_MIN_MS - (Date.now() - startedAt);
      if (remainMin > 0) await sleepMs(remainMin);
      hideMatchmakingTransition();
      enterQuickPlayRoom(matched.code, matched.seatId, matched.token);
      return;
    }
    const res = await postJson('/api/lobby/quick-play', { token: state.lobbyToken, name: state.lobbyName }).then((r) => r.json()).catch(() => null);
    hideMatchmakingTransition();
    if (res && res.ok && res.code && res.seatId) {
      enterQuickPlayRoom(res.code, res.seatId, res.token);
      return;
    }
    if (res && res.empty) {
      $('quick-play-msg').textContent = (res.message && (res.message[lang] || res.message.en)) || t('quickPlayEmpty');
      return;
    }
    $('quick-play-msg').textContent = (res && res.message && (res.message[lang] || res.message.en)) || t('quickPlayFail');
  } finally {
    hideMatchmakingTransition();
    quickPlayBusy = false;
    if (btn) btn.disabled = false;
  }
}
if ($('btn-quick-play')) $('btn-quick-play').onclick = tapQuickPlay;
let shuffledPlayBusy = false;
function canShuffledPlay() { return fullAccess() || passActive(); }
function renderShuffledPlay(tv) {
  const btn = $('btn-shuffled-play');
  const badge = $('shuffled-play-badge');
  const info = $('btn-shuffled-info');
  const open = !!(tv && tv.shuffledPlay) || canShuffledPlay();
  if (btn) {
    btn.classList.toggle('locked', !open);
    btn.disabled = false;
    btn.removeAttribute('aria-disabled');
  }
  if (info) {
    info.disabled = false;
    info.removeAttribute('aria-disabled');
    info.setAttribute('aria-label', t('shuffledPlayInfo'));
  }
  if (badge) badge.classList.toggle('hidden', open);
}
function setShuffledExplainOpen(open) {
  const wrap = $('shuffled-play-wrap');
  const info = $('btn-shuffled-info');
  if (wrap) wrap.classList.toggle('open', !!open);
  if (info) info.setAttribute('aria-expanded', open ? 'true' : 'false');
}
if ($('btn-shuffled-info')) {
  $('btn-shuffled-info').onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const wrap = $('shuffled-play-wrap');
    setShuffledExplainOpen(!(wrap && wrap.classList.contains('open')));
  };
}
document.addEventListener('click', (e) => {
  const wrap = $('shuffled-play-wrap');
  if (wrap && !wrap.contains(e.target)) setShuffledExplainOpen(false);
});
function applyShuffledLook(roll) {
  if (!roll) return;
  // Felt is never shuffled: every Shuffled Play table is Red Hot red.
  shuffledLook = { deck: roll.deck, back: roll.back, table: 'red-hot', redHot: true, botDifficulty: roll.botDifficulty };
  if (roll.hispaniaBack) state.hispaniaBack = roll.hispaniaBack;
  if (roll.deck) noteCardDeck(roll.deck);
  if (roll.back) applyCardBack(roll.back);
  else applyHispaniaTableBack();
  document.body.classList.add('table-red-hot');
  document.body.classList.remove('table-green-felt', 'table-rainbow-felt', 'table-oro-felt');
}
function clearShuffledLook() {
  shuffledLook = null;
  document.body.classList.remove('table-red-hot');
  applyCardBack(savedBack());
  applyTable(savedTable());
  applyHispaniaTableBack();
}
let shuffledReveal = null;
let shuffledRevealCode = null;
function backNameOf(id) {
  const it = window.ChinchonShop && window.ChinchonShop.item(id);
  if (it) return lang === 'es' ? (it.es || it.en) : it.en;
  if (HISPANIA_BACK_OK[id]) return String(id).replace(/-/g, ' ');
  return id || '';
}
function shuffledRevealFinals(res) {
  const lobby = Array.isArray(res.lobby) ? res.lobby : [];
  return {
    deck: res.cardDeck || 'stained-glass',
    mode: res.gameMode || 'classic',
    back: (res.cardDeck === 'hispania' && (res.hispaniaBack || state.hispaniaBack))
      ? (res.hispaniaBack || state.hispaniaBack)
      : (res.cardBack || (shuffledLook && shuffledLook.back) || 'dos-esquinas'),
    bots: Number.isInteger(res.botCount) ? res.botCount : lobby.filter((p) => p.isBot).length,
    difficulty: res.botDifficulty || 'normal',
    humans: Number.isInteger(res.humanCount) ? res.humanCount : lobby.filter((p) => !p.isBot).length,
    out: res.eliminationScore,
    xp: res.winXp || res.xpToWin,
  };
}
function paintShuffledReveal(snap) {
  const box = $('shuffled-reveal');
  if (!box || !snap) return;
  box.classList.remove('hidden');
  const modeKey = snap.display.mode === 'minus10' ? 'shuffledFeltModeMinus10' : snap.display.mode === 'chinchon' ? 'shuffledFeltModeChinchon' : 'shuffledFeltModeClassic';
  const diffKey = snap.display.difficulty === 'easy' ? 'shuffledDiffEasy' : snap.display.difficulty === 'hard' ? 'shuffledDiffHard' : 'shuffledDiffNormal';
  const text = {
    deck: snap.display.deck ? deckNameOf(snap.display.deck) + ' · ' + t(modeKey) : '…',
    back: snap.display.back ? backNameOf(snap.display.back) : '…',
    bots: snap.display.bots != null ? t('shuffleRevealBotsN').replace('{n}', String(snap.display.bots)).replace('{diff}', t(diffKey)) : '…',
    live: snap.display.humans != null ? t('shuffleRevealLiveN').replace('{n}', String(snap.display.humans)) : '…',
    out: snap.display.out != null ? t('shuffledFeltOut').replace('{n}', String(snap.display.out)) : '…',
    xp: snap.display.xp != null ? t('xpToWin').replace('{n}', String(snap.display.xp)) : '…',
  };
  box.querySelectorAll('.sr-row').forEach((row) => {
    const slot = row.dataset.slot;
    const value = row.querySelector('.sr-value');
    if (value) value.textContent = text[slot] || '…';
    row.classList.toggle('locked', !!snap.settled[slot]);
    row.classList.toggle('shuffling', snap.current === slot && !snap.settled[slot]);
  });
}
function ensureShuffledReveal() {
  if (shuffledReveal || !window.ChinchonShuffledReveal) return shuffledReveal;
  shuffledReveal = window.ChinchonShuffledReveal.createReveal({
    reducedMotion: reducedMotion(),
    onUpdate: paintShuffledReveal,
  });
  return shuffledReveal;
}
function primeRedHotWaitAudio() {
  if (window.ChinchonSound && window.ChinchonSound.primeRedHotWait) {
    window.ChinchonSound.primeRedHotWait();
  } else if (window.ChinchonSound && window.ChinchonSound.unlock) {
    window.ChinchonSound.unlock();
  }
}
function stopRedHotWaitAudio() {
  if (window.ChinchonSound && window.ChinchonSound.stopRedHotWait) {
    window.ChinchonSound.stopRedHotWait({ immediate: true });
  }
  if (window.ChinchonSound && window.ChinchonSound.syncRedHotWait) {
    window.ChinchonSound.syncRedHotWait(null);
  }
}
function stopRedHotWaitShow(snap) {
  stopRedHotWaitAudio();
  if (snap) snapShuffledReveal();
  else stopShuffledReveal();
}
function startRedHotRevealShow(res, reveal, finals) {
  const S = window.ChinchonSound;
  const reduced = reducedMotion();
  const muted = !S || S.isMuted();
  if (reduced || muted || !S || !S.syncRedHotWait) {
    if (S && S.syncRedHotWait) S.syncRedHotWait(res);
    reveal.start(finals);
    return;
  }
  const started = S.syncRedHotWait(res);
  const track = S.redHotWaitCurrent && S.redHotWaitCurrent();
  const cues = track && S.cuesForRedHotWaitTrack ? S.cuesForRedHotWaitTrack(track) : null;
  if (!started || !cues) {
    reveal.start(finals);
    return;
  }
  reveal.start(finals, {
    lockTimesMs: cues,
    getNowMs: () => (S.redHotWaitNowMs ? S.redHotWaitNowMs() : 0),
  });
  const playWait = S.whenRedHotWaitPlaying ? S.whenRedHotWaitPlaying() : Promise.resolve(!!started);
  playWait.then((ok) => {
    if (ok) return;
    if (!shuffledReveal || shuffledReveal !== reveal) return;
    if (shuffledRevealCode !== res.code) return;
    if (reveal.snapshot().done) return;
    reveal.start(finals);
  }).catch(() => {
    if (!shuffledReveal || shuffledReveal !== reveal) return;
    if (reveal.snapshot().done) return;
    reveal.start(finals);
  });
}
function renderShuffledReveal(res) {
  const box = $('shuffled-reveal');
  if (!box) return;
  if (!res || !res.shuffledPlay || res.started) {
    stopRedHotWaitShow(false);
    return;
  }
  const reveal = ensureShuffledReveal();
  if (!reveal) return;
  const finals = shuffledRevealFinals(res);
  if (shuffledRevealCode !== res.code) {
    shuffledRevealCode = res.code;
    startRedHotRevealShow(res, reveal, finals);
    return;
  }
  if (window.ChinchonSound && window.ChinchonSound.syncRedHotWait) window.ChinchonSound.syncRedHotWait(res);
  reveal.updateFinals(finals);
  reveal.updateLive(finals.humans);
}
function snapShuffledReveal() {
  if (shuffledReveal) shuffledReveal.snap();
}
function stopShuffledReveal() {
  if (shuffledReveal) shuffledReveal.stop();
  shuffledReveal = null;
  shuffledRevealCode = null;
  const box = $('shuffled-reveal');
  if (box) box.classList.add('hidden');
}
function showShuffledRoll(roll) {
  const el = $('shuffled-play-roll');
  if (!el || !roll) return;
  el.textContent = t('shuffledPlayRoll')
    .replace('{mode}', roll.gameMode || '')
    .replace('{deck}', roll.deck || '')
    .replace('{table}', t('redHot'))
    .replace('{score}', roll.targetScore != null ? String(roll.targetScore) : '');
  const diffKey = roll.botDifficulty === 'easy' ? 'shuffledDiffEasy' : roll.botDifficulty === 'hard' ? 'shuffledDiffHard' : 'shuffledDiffNormal';
  if (roll.winXp != null) el.textContent += ' · ' + t('xpToWin').replace('{n}', String(roll.winXp));
  el.textContent += ' · ' + t(diffKey) + ' · ' + t('redHot') + ' · ' + t('shuffledAbandonNote');
  el.classList.remove('hidden');
}
async function tapShuffledPlay() {
  if (shuffledPlayBusy) return;
  if (!canShuffledPlay()) {
    setShopOpen(true, 'pass');
    return;
  }
  if (!state.lobbyToken) { $('lobby-name').focus(); return; }
  // iOS Safari drops the tap's audio permission across the shuffled-play fetch.
  // Prime the reused wait Audio element now, while this click is still live.
  primeRedHotWaitAudio();
  shuffledPlayBusy = true;
  const btn = $('btn-shuffled-play');
  if (btn) btn.disabled = true;
  $('quick-play-msg').textContent = '';
  try {
    const res = await postJson('/api/lobby/shuffled-play', { token: state.lobbyToken }).then((r) => r.json()).catch(() => null);
    if (res && res.ok && res.code && res.seatId) {
      applyShuffledLook(res.roll);
      if (!res.rejoined) showShuffledRoll(res.roll);
      enterQuickPlayRoom(res.code, res.seatId, res.token);
      if (res.waitingForLive) $('room-waiting').textContent = t('shuffledPlayWait');
      return;
    }
    // Dec 31, 2026: only a real pass refusal says "Premier Pass members only".
    $('quick-play-msg').textContent = (res && res.message && (res.message[lang] || res.message.en))
      || (res && res.code === 'needs-pass' ? t('shuffledPlayLocked') : t('shuffledPlayFailed'));
  } finally {
    shuffledPlayBusy = false;
    if (btn) btn.disabled = false;
  }
}
if ($('btn-shuffled-play')) $('btn-shuffled-play').onclick = tapShuffledPlay;
// Walk into a dealt room (legacy table Start hand-off, still used if a poll carries placed).
function enterTableRoom(code, seatId) {
  clearInterval(lobbyTimer);
  state.code = code;
  state.seatId = seatId;
  state.sessionToken = null; // the first poll adopts this seat's token
  persistSeat(code, seatId);
  show($('lobby'));
  clearInterval(state.pollTimer);
  enterGame();
}

// Lobby polling (R50, Dec 13, 2026: "fix the railway load"). Every open lobby
// tab polls, so the rate depends on need: a seated player polls fast (the
// hand-off into a dealt game must feel instant), anyone else polls slowly, and
// a hidden tab slower still. A poll that finds nothing new gets a tiny reply
// (the page sends the fingerprint it last saw as v). Keep these equal to
// POLL_*_MS in src/lobby-table.js (a test checks).
const LOBBY_POLL_SEATED_MS = 2000;
const LOBBY_POLL_IDLE_MS = 4000;
const LOBBY_POLL_HIDDEN_MS = 10000;
let lobbyV = null;       // fingerprint of the last full lobby reply
let lobbyLastAt = 0;     // when the last poll went out
function lobbyDelay() {
  if (tableView && tableView.youTable) return LOBBY_POLL_SEATED_MS;
  return document.hidden ? LOBBY_POLL_HIDDEN_MS : LOBBY_POLL_IDLE_MS;
}
// The timer ticks every 2s; a tick only polls when this player's rate says so.
function lobbyTick() {
  if (Date.now() - lobbyLastAt >= lobbyDelay() - 400) return lobbyPoll();
}
function startLobbyPolling() {
  clearInterval(lobbyTimer);
  lobbyV = null; // the screen may be stale: the next reply is a full one
  lobbyTimer = setInterval(lobbyTick, LOBBY_POLL_SEATED_MS);
}
// Coming back to the tab: catch up at once.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !lobbyTimer || state.code || !state.lobbyToken) return;
  if ($('lobby-main').classList.contains('hidden') || $('globby').classList.contains('hidden')) return;
  lobbyPoll();
});

async function lobbyPoll() {
  if (!state.lobbyToken) return;
  lobbyLastAt = Date.now();
  const vq = lobbyV ? `&v=${encodeURIComponent(lobbyV)}` : '';
  const res = await fetch(`/api/lobby/state?token=${state.lobbyToken}${actQ('lobby')}${vq}`).then((r) => r.json()).catch(() => null);
  if (!res) return;
  if (staleBuild(res.build)) return;
  // Nothing changed since the last full reply: keep what is on screen (R50).
  if (res.same) return;
  if (Array.isArray(res.members)) state.lobbyMembers = res.members;
  if (res.goldenCrownAccountId !== undefined || res.silverBadgeAccountId !== undefined) notePodium(res);
  if (Array.isArray(res.gameModeCatalog)) state.gameModeCatalog = res.gameModeCatalog;
  // Removed for being idle 30 min (Nov 3, 2026): back to the start screen,
  // with a note, instead of the self-heal below quietly re-entering.
  if (res.removed === 'idle') { backToLanding(t('idleRemoved')); return; }
  if (res.removed === 'suspended') { suspendedOut(res); return; }
  // Self-heal: if we have a token but the server no longer lists us (e.g. the
  // free instance restarted and wiped the in-memory lobby), re-enter so we stay
  // in the lobby. Guard against a loop.
  const listed = res.youIn === undefined ? res.members.some((m) => m.name === state.lobbyName) : res.youIn;
  if (!lobbyPoll._healing && state.lobbyName && !listed) {
    lobbyPoll._healing = true;
    const r2 = await postJson('/api/lobby/enter', { name: state.lobbyName, token: state.lobbyToken, build: PAGE_BUILD }).then((r) => r.json()).catch(() => null);
    if (r2 && r2.removed === 'idle') { lobbyPoll._healing = false; backToLanding(t('idleRemoved')); return; }
    // A name saved before the Nov 29 name rules (accents, spaces, a bot's
    // name) is refused now: back to the start with the reason, no retry loop.
    if (r2 && r2.message && !r2.token) { lobbyPoll._healing = false; backToLanding(serverMsg(r2)); return; }
    if (r2 && r2.token) {
      state.lobbyToken = r2.token;
      state.lobbyName = r2.name;
      persistLobby(r2.token, r2.name);
    }
    lobbyPoll._healing = false;
    return lobbyPoll();
  }
  // A table Start seated us in a room (R49): walk in, once.
  if (res.placed && res.placed.code && !state.code) { enterTableRoom(res.placed.code, res.placed.seatId); return; }
  if (res.hostLeftNotice) showHostLeftNotice(res.hostLeftNotice[lang] || res.hostLeftNotice.en);
  renderQuickPlay(res);
  renderShuffledPlay(res);
  renderPlayerOfMonth();
  renderAnnouncements(res);
  renderPausedSoloBanner(res.pausedSolo);
  lobbyV = res.v || null;
  // General chat (append only unseen). History already in the lobby is not unread.
  const log = $('lobby-chat-log');
  const msgs = res.chat || [];
  const primed = lobbyChatPrimed;
  if (msgs.length < lobbyChatSeen) { lobbyChatSeen = 0; log.innerHTML = ''; }
  if (msgs.length === 0) {
    if (!log.querySelector('.chat-empty')) {
      log.innerHTML = `<div class="chat-empty dim">${escapeHtml(t('noMessagesYet'))}</div>`;
    }
  } else {
    const empty = log.querySelector('.chat-empty');
    if (empty) empty.remove();
    for (let i = lobbyChatSeen; i < msgs.length; i++) {
      const m = msgs[i];
      const div = document.createElement('div');
      div.className = 'chat-msg' + (m.system ? ' system' : '');
      div.innerHTML = `<b>${escapeHtml(m.system ? m.name : dn(m))}:</b> `;
      const textEl = document.createElement('span');
      fillChatText(textEl, m.text);
      div.appendChild(textEl);
      const mine = !m.system && (m.name === state.lobbyName || dn(m) === state.lobbyName);
      const mentioned = !m.system && !mine && handlesApi() && myHandle() && handlesApi().mentionsHandle(m.text, myHandle());
      if (mentioned) div.classList.add('chat-mentioned');
      log.appendChild(div);
      if (primed && !lobbyChatIsOpen() && !mine) lobbyChatUnread++;
      if (primed && mentioned) {
        lobbyChatMentioned = true;
        playMentionChime();
      }
    }
  }
  lobbyChatSeen = msgs.length;
  lobbyChatPrimed = true;
  renderLobbyChatBadge();
  if (lobbyChatIsOpen()) log.scrollTop = log.scrollHeight;
}

// Scores next to names (Nov 3, 2026, Dannel): the number is bold black on a
// white circle, a different colour from the name, and a little bigger.
// Crash rejoin (Nov 29, 2026): a small tag on a seat whose player has dropped,
// and "bot playing" while the stand-in plays their turns.
function awayTagHtml(p) {
  if (!p || p.isBot || p.spectator || p.out) return '';
  if (p.standIn) return ` <span class="away-tag standin" title="${escapeHtml(t('standInTitle'))}">${escapeHtml(t('standInTag'))}</span>`;
  if (p.dropped) return ` <span class="away-tag">${escapeHtml(t('awayTag'))}</span>`;
  return '';
}

function scoreBadge(n) {
  return `<span class="score-badge">${escapeHtml(String(n))}</span>`;
}

// R59 (Dec 13, 2026): a guest is shown as "Guest <name>" / "Invitado <name>"
// in THIS viewer's language. The server sends the raw name plus guest: true.
function dn(o) {
  if (!o) return '';
  const N = window.ChinchonNames;
  return N ? N.displayName(o.name, !!o.guest, lang) : String(o.name || '');
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function handlesApi() { return window.ChinchonHandles || null; }
function countriesApi() { return window.ChinchonCountries || null; }
function myHandle() {
  if (state.account && state.account.handle) return String(state.account.handle).toLowerCase();
  const H = handlesApi();
  if (H && state.lobbyName) return H.guestHandle(state.lobbyName);
  return null;
}
function flagHtml(code) {
  const C = countriesApi();
  if (!C || !code || !C.isCountry(code)) return '';
  const name = C.countryName(code, lang);
  return `<span class="country-flag" title="${escapeHtml(name)}" aria-label="${escapeHtml(name)}">${C.flagEmoji(code)}</span>`;
}
function nameWithFlagHtml(o) {
  return `${flagHtml(o && o.country)}${escapeHtml(dn(o))}`;
}
function fillCountrySelect(sel, selected) {
  if (!sel) return;
  const C = countriesApi();
  const keep = selected != null ? selected : sel.value;
  sel.textContent = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = t('countryNone');
  sel.appendChild(none);
  if (C) {
    for (const row of C.countryList(lang)) {
      const opt = document.createElement('option');
      opt.value = row.code;
      opt.textContent = `${C.flagEmoji(row.code)} ${row.name}`;
      sel.appendChild(opt);
    }
  }
  sel.value = keep && C && C.isCountry(keep) ? String(keep).toUpperCase() : '';
}
function fillCountrySelects() {
  fillCountrySelect($('auth-country-input'), authState.country || ($('auth-country-input') && $('auth-country-input').value));
  fillCountrySelect($('auth-signup-country'), authState.country || ($('auth-signup-country') && $('auth-signup-country').value));
  fillCountrySelect($('account-country-input'), (state.account && state.account.country) || '');
}
function mentionChoices(kind) {
  if (kind === 'lobby') return (state.lobbyMembers || []).map((m) => ({ handle: m.handle, name: m.name, guest: !!m.guest }));
  const v = state.view || {};
  return (v.opponents || []).filter((o) => !o.isBot).map((o) => ({ handle: o.handle, name: o.name, guest: !!o.guest }));
}
function fillChatText(el, text) {
  const H = handlesApi();
  if (!el) return;
  if (H) el.innerHTML = H.mentionHtml(text);
  else el.textContent = text == null ? '' : String(text);
}
function playMentionChime() {
  try {
    const S = window.ChinchonSound;
    if (S && typeof S.play === 'function' && !(typeof S.isMuted === 'function' && S.isMuted())) S.play('mention');
  } catch (_) { /* sound is optional */ }
}
const mentionUi = { lobby: { open: false, index: 0, items: [] }, table: { open: false, index: 0, items: [] } };
function mentionPop(kind) { return $(kind === 'lobby' ? 'lobby-mention-pop' : 'table-mention-pop'); }
function mentionInput(kind) { return $(kind === 'lobby' ? 'lobby-chat-input' : 'chat-input'); }
function hideMentionPop(kind) {
  const pop = mentionPop(kind);
  if (pop) { pop.classList.add('hidden'); pop.textContent = ''; }
  mentionUi[kind].open = false;
  mentionUi[kind].items = [];
  mentionUi[kind].index = 0;
}
function renderMentionPop(kind) {
  const pop = mentionPop(kind);
  const ui = mentionUi[kind];
  if (!pop) return;
  pop.textContent = '';
  if (!ui.items.length) { hideMentionPop(kind); return; }
  ui.items.forEach((item, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mention-opt' + (i === ui.index ? ' active' : '');
    btn.setAttribute('role', 'option');
    btn.textContent = '@' + item.handle + (item.name ? ' · ' + item.name : '');
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); insertMention(kind, item.handle); });
    pop.appendChild(btn);
  });
  pop.classList.remove('hidden');
  ui.open = true;
}
function updateMentionPop(kind) {
  const H = handlesApi();
  const input = mentionInput(kind);
  if (!H || !input) { hideMentionPop(kind); return; }
  const q = H.mentionQueryAt(input.value, input.selectionStart);
  if (!q) { hideMentionPop(kind); return; }
  mentionUi[kind].items = H.filterMentionChoices(mentionChoices(kind), q.query);
  mentionUi[kind].index = 0;
  renderMentionPop(kind);
}
function insertMention(kind, handle) {
  const H = handlesApi();
  const input = mentionInput(kind);
  if (!H || !input) return;
  const q = H.mentionQueryAt(input.value, input.selectionStart);
  const start = q ? q.start : input.selectionStart;
  const before = input.value.slice(0, start);
  const after = input.value.slice(input.selectionStart);
  input.value = `${before}@${handle} ${after}`.slice(0, 160);
  hideMentionPop(kind);
  input.focus({ preventScroll: true });
}
function onMentionKey(kind, e) {
  const ui = mentionUi[kind];
  if (!ui.open) return false;
  if (e.key === 'ArrowDown') { e.preventDefault(); ui.index = (ui.index + 1) % ui.items.length; renderMentionPop(kind); return true; }
  if (e.key === 'ArrowUp') { e.preventDefault(); ui.index = (ui.index - 1 + ui.items.length) % ui.items.length; renderMentionPop(kind); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    const item = ui.items[ui.index];
    if (item) insertMention(kind, item.handle);
    return true;
  }
  if (e.key === 'Escape') { e.preventDefault(); hideMentionPop(kind); return true; }
  return false;
}
function wireMentionInput(kind) {
  const input = mentionInput(kind);
  if (!input || !input.addEventListener) return;
  input.addEventListener('input', () => updateMentionPop(kind));
  input.addEventListener('click', () => updateMentionPop(kind));
  input.addEventListener('keydown', (e) => { onMentionKey(kind, e); });
  input.addEventListener('blur', () => setTimeout(() => hideMentionPop(kind), 120));
}

function soonJson(method, body) {
  const payload = JSON.stringify(body || {});
  return fetch('/api/lobby/announcements', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: payload,
  }).then((r) => r.json().then((json) => ({ status: r.status, json })).catch(() => ({ status: r.status, json: null })));
}

function renderAnnouncements(res) {
  if (res) {
    soonState = {
      announcements: Array.isArray(res.announcements) ? res.announcements : [],
      canEditAnnouncements: !!res.canEditAnnouncements,
    };
  }
  const board = $('lobby-soon');
  const list = $('lobby-soon-list');
  const editBtn = $('btn-soon-edit');
  if (!board || !board.classList) return;
  const items = soonState.announcements || [];
  const canEdit = !!soonState.canEditAnnouncements;
  const show = canEdit || items.length > 0;
  board.classList.toggle('hidden', !show);
  board.classList.toggle('is-empty', items.length === 0);
  if (editBtn && editBtn.classList) {
    editBtn.classList.toggle('hidden', !canEdit);
    editBtn.textContent = t('editBoard');
  }
  if ($('lobby-soon-title')) $('lobby-soon-title').textContent = t('comingSoon');
  if (list) {
    list.innerHTML = '';
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = lang === 'es' ? (item.es || item.en || '') : (item.en || item.es || '');
      list.appendChild(li);
    }
  }
  if (soonEditorOpen) fillSoonEditor(false);
}

function fillSoonEditor(resetMsg) {
  const list = $('soon-editor-list');
  if (!list) return;
  if (resetMsg && $('soon-editor-msg')) $('soon-editor-msg').textContent = '';
  list.innerHTML = '';
  for (const item of soonState.announcements || []) {
    const li = document.createElement('li');
    li.dataset.id = item.id;
    li.innerHTML = `<label>EN</label><input class="soon-en" maxlength="140" />`
      + `<label>ES</label><input class="soon-es" maxlength="140" />`
      + `<div class="soon-item-actions"><button type="button" class="small soon-del">${escapeHtml(t('deleteSoon'))}</button></div>`;
    li.querySelector('.soon-en').value = item.en || '';
    li.querySelector('.soon-es').value = item.es || '';
    li.querySelector('.soon-del').onclick = async () => {
      const out = await soonJson('DELETE', { id: item.id });
      if (out.status === 200) {
        soonState.announcements = (out.json && out.json.items) || [];
        renderAnnouncements();
        fillSoonEditor(true);
        lobbyV = null;
        lobbyPoll();
      }
    };
    list.appendChild(li);
  }
}

function openSoonEditor() {
  if (!soonState.canEditAnnouncements) return;
  soonEditorOpen = true;
  $('soon-editor').classList.remove('hidden');
  fillSoonEditor(true);
  const input = $('soon-new-text');
  if (input && input.focus) input.focus();
}

function closeSoonEditor() {
  soonEditorOpen = false;
  $('soon-editor').classList.add('hidden');
}

if ($('btn-soon-edit')) $('btn-soon-edit').onclick = openSoonEditor;
if ($('btn-soon-close')) $('btn-soon-close').onclick = closeSoonEditor;
if ($('soon-editor')) {
  $('soon-editor').addEventListener('click', (e) => {
    if (e.target === $('soon-editor')) closeSoonEditor();
  });
}
if ($('btn-soon-add')) {
  $('btn-soon-add').onclick = async () => {
    const input = $('soon-new-text');
    const text = input && input.value ? input.value.trim() : '';
    const msg = $('soon-editor-msg');
    if (!text) { if (msg) msg.textContent = t('soonEmpty'); return; }
    if ((soonState.announcements || []).length >= 3) { if (msg) msg.textContent = t('soonFull'); return; }
    const out = await soonJson('POST', { text, lang });
    if (out.status !== 200) {
      if (msg) msg.textContent = (out.json && out.json.code === 'full') ? t('soonFull') : t('soonEmpty');
      return;
    }
    if (input) input.value = '';
    soonState.announcements = (out.json && out.json.items) || [];
    if (msg) msg.textContent = out.json && out.json.translated === false ? t('soonOffline') : t('soonSaved');
    renderAnnouncements();
    fillSoonEditor(false);
    lobbyV = null;
    lobbyPoll();
  };
}
if ($('soon-new-text')) {
  $('soon-new-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-soon-add').click();
  });
}
if ($('btn-soon-save')) {
  $('btn-soon-save').onclick = async () => {
    const rows = [...document.querySelectorAll('#soon-editor-list li')];
    const items = rows.map((li) => ({
      id: li.dataset.id,
      en: (li.querySelector('.soon-en') && li.querySelector('.soon-en').value) || '',
      es: (li.querySelector('.soon-es') && li.querySelector('.soon-es').value) || '',
      sourceLang: lang,
    }));
    const out = await soonJson('PUT', { items });
    const msg = $('soon-editor-msg');
    if (out.status === 200) {
      soonState.announcements = (out.json && out.json.items) || [];
      if (msg) msg.textContent = t('soonSaved');
      renderAnnouncements();
      fillSoonEditor(false);
      lobbyV = null;
      lobbyPoll();
    }
  };
}
if ($('btn-soon-clear')) {
  $('btn-soon-clear').onclick = async () => {
    const out = await soonJson('DELETE', { all: true });
    if (out.status === 200) {
      soonState.announcements = [];
      renderAnnouncements();
      fillSoonEditor(true);
      lobbyV = null;
      lobbyPoll();
    }
  };
}

$('btn-lobby-enter').onclick = enterLobby;
$('lobby-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') landingGo(); });
$('btn-lobby-chat-send').onclick = async () => {
  const input = $('lobby-chat-input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  await postJson('/api/lobby/chat', { token: state.lobbyToken, text }).catch(() => null);
  await lobbyPoll();
};
$('lobby-chat-input').addEventListener('keydown', (e) => {
  if (onMentionKey('lobby', e)) return;
  if (e.key === 'Enter') $('btn-lobby-chat-send').click();
});
wireMentionInput('lobby');

// Lobby General chat starts contracted. Opening is a player action; new
// messages while contracted only bump the unread badge.
let lobbyChatUnread = 0;
let lobbyChatPrimed = false;
let lobbyChatMentioned = false;
function lobbyChatIsOpen() {
  const box = $('lobby-chat');
  return !!(box && box.classList && !box.classList.contains('collapsed'));
}
function renderLobbyChatBadge() {
  const badge = $('lobby-chat-badge');
  if (!badge || !badge.classList) return;
  badge.textContent = lobbyChatMentioned ? '@' : (lobbyChatUnread > 9 ? '9+' : String(lobbyChatUnread));
  badge.classList.toggle('mention', !!lobbyChatMentioned);
  badge.classList.toggle('hidden', (lobbyChatUnread === 0 && !lobbyChatMentioned) || lobbyChatIsOpen());
}
function setLobbyChatOpen(open, opts) {
  const box = $('lobby-chat');
  const toggle = $('btn-lobby-chat-toggle');
  if (!box || !box.classList) return;
  const wantOpen = !!open;
  box.classList.toggle('collapsed', !wantOpen);
  if (toggle && toggle.setAttribute) toggle.setAttribute('aria-expanded', wantOpen ? 'true' : 'false');
  if (wantOpen) {
    lobbyChatUnread = 0;
    lobbyChatMentioned = false;
    renderLobbyChatBadge();
    const log = $('lobby-chat-log');
    if (log) log.scrollTop = log.scrollHeight;
    if (!opts || opts.focus !== false) {
      const input = $('lobby-chat-input');
      if (input && input.focus) input.focus({ preventScroll: true });
    }
  } else {
    renderLobbyChatBadge();
  }
}
if ($('btn-lobby-chat-toggle') && $('btn-lobby-chat-toggle').addEventListener) {
  $('btn-lobby-chat-toggle').addEventListener('click', () => setLobbyChatOpen(!lobbyChatIsOpen()));
}

// Create / Join from the lobby route into the room-setup screen.
$('btn-go-create').onclick = () => {
  clearInterval(lobbyTimer);
  show($('lobby'));
  showCreatePane();
};
$('btn-go-join').onclick = () => {
  clearInterval(lobbyTimer);
  show($('lobby'));
  showJoinPane();
};
$('back-to-create').onclick = showCreatePane;
function noteHostLeftClosed(res) {
  const msg = (res && res.message && (res.message[lang] || res.message.en)) || t('shuffledHostLeft');
  state.hostLeftNotice = msg;
}
function showHostLeftNotice(msg) {
  const text = msg || state.hostLeftNotice;
  if (!text) return;
  state.hostLeftNotice = null;
  const el = $('quick-play-msg');
  if (el) el.textContent = text;
}
function goToLobby() {
  clearInterval(state.pollTimer);
  clearPlaying();
  stopRedHotWaitShow(false);
  clearShuffledLook();
  state.code = null;
  state.seatId = null;
  state.sessionToken = null;
  state.cardDeck = 'stained-glass';
  state.hispaniaBack = null;
  state.view = null;
  closeMeldZoom();
  postMatchSummary = null;
  applyHispaniaTableBack();
  applyCardBack(savedBack());
  show($('globby'));
  showLobbyMain();
  $('lobby-enter').classList.add('hidden');
  showHostLeftNotice();
  setLobbyChatOpen(false, { focus: false });
  lobbyPoll();
  startLobbyPolling();
}

// Hard-disconnect: another device reclaimed this seat mid-game. Stop polling
// the game and show a one-screen displaced view with a "make a new game" action.
function showDisplaced() {
  clearInterval(state.pollTimer);
  clearPlaying();
  stopRedHotWaitShow(false);
  state.code = null;
  state.seatId = null;
  state.sessionToken = null;
  show($('displaced-panel'));
  $('displaced-msg').textContent = t('seatReconnectedMsg');
  $('displaced-new-game').onclick = () => {
    $('displaced-panel').classList.add('hidden');
    clearLobby();
    $('lobby-name').value = '';
    $('lobby-name').focus();
    show($('globby'));
    showLobbyMain();
    $('lobby-enter').classList.remove('hidden');
    lobbyPoll();
    startLobbyPolling();
  };
}
$('btn-back-lobby').onclick = goToLobby;

// Gameplay rules screen: a black, in-game-styled reference of every rule (no
// numbers; bold titles). Opens from the lobby; no voice yet — just readable.
function renderGameplayRules() {
  const wrap = $('gameplay-rules');
  wrap.innerHTML = '';
  for (const group of rulesForLang(lang)) {
    const card = document.createElement('section');
    card.className = 'rules-mode';
    const modeTitle = document.createElement('h2');
    modeTitle.className = 'rules-mode-title';
    modeTitle.textContent = group.mode;
    card.appendChild(modeTitle);
    for (const r of group.sections) {
      const block = document.createElement('div');
      block.className = 'rule-block';
      const title = document.createElement('h3');
      title.className = 'rule-title';
      title.textContent = r.title;
      const body = document.createElement('p');
      body.className = 'rule-body';
      body.textContent = r.body;
      block.appendChild(title);
      block.appendChild(body);
      card.appendChild(block);
    }
    wrap.appendChild(card);
  }
  // Reflect the active language on the in-overlay toggle so it's obvious
  // which language the rules are showing (and it follows the global pick).
  document.querySelectorAll('#gameplay .lang-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.lang === lang);
  });
};
// "Play solo": pick a deck, then start vs 2 random family bots.
$('btn-gameplay').onclick = () => {
  clearInterval(lobbyTimer);
  show($('lobby'));
  showSoloPane();
};
window.startPracticeVsBot = () => {
  if (!state.name) {
    state.name = 'Guest' + String(Math.floor(100 + Math.random() * 900));
    if ($('name-input')) $('name-input').value = state.name;
  }
  if (creatingRoom) return;
  creatingRoom = true;
  const deck = applyDeckChoice(soloDeckChoice(), true);
  createRoom('private', 1, 'solo', deck).finally(() => {
    creatingRoom = false;
  });
};
$('btn-solo-start').onclick = () => {
  if (creatingRoom) return;
  creatingRoom = true;
  const deck = applyDeckChoice(soloDeckChoice(), true);
  const btn = $('btn-solo-start');
  btn.disabled = true;
  createRoom('private', parseInt(($('solo-bots') || {}).value, 10) || 1, 'solo', deck).finally(() => {
    creatingRoom = false;
    btn.disabled = false;
  });
};
// The Rules screen's English/Español buttons use the global .lang-btn handler
// (setLang). Do NOT assign their onclick again here: that used to replace the
// handler, so the tap re-drew the rules in the OLD language and nothing changed.
function openRules(from) {
  state.rulesFrom = from === 'lobby' ? 'lobby' : 'landing';
  clearInterval(lobbyTimer);
  renderGameplayRules();
  const close = $('btn-gameplay-close');
  if (close) {
    close.dataset.i18n = state.rulesFrom === 'lobby' ? 'backToLobby' : 'back';
    close.textContent = t(close.dataset.i18n);
  }
  show($('gameplay'));
  const pane = $('gameplay');
  pane.tabIndex = -1;
  pane.scrollTop = 0;
  pane.focus({ preventScroll: true });
}
function closeRules() {
  show($('globby'));
  if (state.rulesFrom === 'landing') {
    $('lobby-enter').classList.remove('hidden');
    $('lobby-main').classList.add('hidden');
    try { if (/^\/rules\/?$/.test(location.pathname)) history.replaceState(null, '', '/'); } catch (_) { /* ignore */ }
    return;
  }
  showLobbyMain();
  startLobbyPolling();
}
$('btn-gameplay-close').onclick = () => closeRules();
// Top-bar Rules pill (next to Leave) opens the same Gameplay rules overlay.
$('btn-rules-top').onclick = () => openRules('lobby');
// Landing Rules is a real link to the crawlable /rules page (no lobby needed).
// Inside the rules overlay: the tutorial button. Dec 13, 2026 (Dannel): it
// opens the guided tutorial, three short scripted lessons (Chinchon, -10 close,
// close with a low leftover) that end back in the lobby. It is solo and
// private: no room, no lobby entry, no XP or coins. Drawn by
// public/guided-tutorial.js; judged by src/guided-tutorial.js on the server.
$('btn-gameplay-tutorial').onclick = () => {
  clearInterval(lobbyTimer);
  if (window.GuidedTutorial) window.GuidedTutorial.start();
};
// Dec 13, 2026 (Dannel): the same guided tutorial from the landing page.
$('btn-landing-tutorial').onclick = () => {
  if (window.GuidedTutorial) window.GuidedTutorial.start('landing');
};
if ($('btn-guide-tutorial')) {
  $('btn-guide-tutorial').onclick = () => {
    if ($('btn-landing-tutorial')) $('btn-landing-tutorial').click();
  };
}
if ($('btn-guide-guest')) {
  $('btn-guide-guest').onclick = () => {
    if ($('btn-play-guest')) $('btn-play-guest').click();
  };
}

// Leave the global lobby entirely: drop the name + token on the server, clear
// localStorage, stop polling, and return to the landing (name-entry) screen.
$('btn-leave-lobby').onclick = async () => {
  if (!window.confirm('Leave the lobby? You’ll go back to the start screen.')) return;
  await postJson('/api/lobby/leave', { token: state.lobbyToken }).catch(() => null);
  backToLanding('');
  $('lobby-name').focus();
};

// Leave the lobby on this device: stop polling, forget the name + token and
// show the landing (name-entry) screen with an optional note.
// Dec 13, 2026: the account was suspended while this tab was open (the server
// ended the session and removed the seat). Back to the start screen with the
// server's message (EN or ES), shown as signed out.
function suspendedOut(res) {
  clearInterval(state.pollTimer);
  if (typeof clearPlaying === 'function') clearPlaying();
  stopRedHotWaitShow(false);
  state.code = null;
  state.seatId = null;
  state.sessionToken = null;
  backToLanding(serverMsg(res));
  refreshAccount();
}

function backToLanding(msg) {
  clearInterval(lobbyTimer);
  clearLobby();
  state.lobbyToken = null;
  state.lobbyName = null;
  show($('globby'));
  $('lobby-main').classList.add('hidden');
  $('lobby-enter').classList.remove('hidden');
  if ($('guest-choice')) $('guest-choice').classList.add('hidden');
  $('lobby-name').value = state.account ? ('@' + String(state.account.handle || state.account.name || '').replace(/^@/, '')) : '';
  $('lobby-msg').textContent = msg || '';
  hideNameConfirm(false);
  updateNamePreview();
}

// ----------------------------------------------------------- names
// Nov 29, 2026 (Dannel): names 3-14, never a bot's name.
// Dec 13, 2026 (R59): letters, n-tilde, digits and spaces; accents on vowels
// fold as you type (Jose -> Jose). Symbols stay in the field so the check can
// refuse them with "Use only letters, numbers and spaces." The rules live in
// public/player-names.js, shared with the server.
const Names = window.ChinchonNames;
function filterNameValue(raw) {
  return Names.filterNameInput(raw);
}
function filterNameField(e) {
  const el = e.target;
  if (el.readOnly) return;
  const clean = filterNameValue(el.value);
  if (clean !== el.value) el.value = clean;
}
$('lobby-name').addEventListener('input', filterNameField);
$('auth-name-input').addEventListener('input', filterNameField);
$('auth-name-input').addEventListener('input', () => {
  const raw = $('auth-name-input').value;
  const box = $('auth-name-preview');
  if (!box) return;
  if (!raw.trim()) { box.classList.add('hidden'); return; }
  const pv = previewFor(raw, 'new-account');
  box.classList.remove('hidden');
  box.classList.toggle('error', !pv.ok);
  box.textContent = pv.ok ? appearText(pv.display) : (pv.message[lang] || pv.message.en);
});
// A server error in the player's language: name errors carry { message: { en, es } }.
function serverMsg(res) {
  if (!res) return '';
  if (res.message && typeof res.message === 'object') return res.message[lang] || res.message.en || res.error || '';
  return res.error || '';
}
function savedNameOk(name) {
  const c = Names.checkPlayerName(name);
  return !!c.name && c.name === String(name || '');
}

// ------------------------------------------------ R59 name preview + confirm
// Landing page: after a name is typed, show the final display name exactly as
// others will see it, and require Continue before entering. Signed-in players
// see their locked name with Continue only.
let nameConfirming = false;      // the confirm step is on screen
let signedInNameConfirmed = false; // an existing account pressed Continue
function previewFor(raw, kind) {
  return Names.previewName(raw, kind, lang);
}
function appearText(display) {
  return t('appearAs') + ' ' + display;
}
function landingKind() {
  return state.account ? 'account' : 'guest';
}
function updateNamePreview() {
  const box = $('name-preview');
  const input = $('lobby-name');
  if (state.account) {
    box.textContent = '';
    box.classList.add('hidden');
    box.classList.remove('error');
    return true;
  }
  const raw = input.value;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('@') || trimmed.includes('@')) {
    box.classList.add('hidden');
    box.textContent = '';
    box.classList.remove('error');
    return false;
  }
  const pv = previewFor(raw, 'guest');
  box.classList.remove('hidden');
  if (!pv.ok) {
    box.textContent = pv.message[lang] || pv.message.en;
    box.classList.add('error');
    $('btn-name-continue').disabled = true;
    return false;
  }
  box.textContent = appearText(pv.display);
  box.classList.remove('error');
  $('btn-name-continue').disabled = false;
  return true;
}
function showNameConfirm() {
  const ok = updateNamePreview();
  if (!state.account && !$('lobby-name').value.trim()) { $('lobby-name').focus(); return; }
  nameConfirming = true;
  $('name-confirm').classList.remove('hidden');
  $('btn-go-lobby').classList.add('hidden');
  if ($('btn-play-guest')) $('btn-play-guest').classList.add('hidden');
  $('btn-name-edit').classList.toggle('hidden', !!state.account);
  $('btn-name-continue').disabled = !ok;
  $('lobby-name').readOnly = true;
  if (ok) $('btn-name-continue').focus();
}
function hideNameConfirm(edit) {
  nameConfirming = false;
  $('name-confirm').classList.add('hidden');
  $('btn-go-lobby').classList.remove('hidden');
  renderGuestPlayButton();
  applyCreateGuestState();
  if (!state.account) $('lobby-name').readOnly = false;
  if (edit && !state.account) { $('lobby-name').focus(); }
}
// Signed-out ads visitors can skip typing: a blank name becomes Player / Jugador,
// which the guest helper then shows as Guest Player / Invitado Jugador.
function defaultGuestPlayName() {
  return t('player');
}
function renderGuestPlayButton() {
  const hideGuest = !!state.account || nameConfirming;
  ['btn-signin-returning', 'btn-signin', 'btn-play-guest'].forEach((id) => {
    const el = $(id);
    if (el) el.classList.toggle('hidden', hideGuest);
  });
  const goBtn = $('btn-go-lobby');
  if (goBtn) goBtn.classList.toggle('hidden', !state.account || nameConfirming);
  const btn = $('btn-play-guest');
  if (!btn) return;
  if (state.account && $('guest-choice')) $('guest-choice').classList.add('hidden');
}
function showGuestChoice() {
  if (state.account) return;
  hideNameConfirm(false);
  $('lobby-enter').classList.add('hidden');
  $('guest-choice').classList.remove('hidden');
}
function hideGuestChoice() {
  $('guest-choice').classList.add('hidden');
  $('lobby-enter').classList.remove('hidden');
  renderGuestPlayButton();
}
function formatGuestAtName(raw) {
  const stripped = String(raw == null ? '' : raw).trim().replace(/^@+/, '');
  const clean = Names.stripGuestPrefix(Names.cleanName(stripped).name);
  if (!clean) return '';
  return clean === clean.toLowerCase() ? (clean.charAt(0).toUpperCase() + clean.slice(1)) : clean;
}
async function startGuestDirectTable(raw) {
  if (guestPlayBusy || enteringLobby || quickPlayBusy) return;
  if (state.account) return;
  const clean = formatGuestAtName(raw);
  const check = Names.checkPlayerName(clean);
  if (check.error) {
    const msg = Names.NAME_MSGS[check.error];
    $('lobby-msg').textContent = (msg && (msg[lang] || msg.en)) || check.error;
    $('lobby-name').focus();
    return;
  }
  guestPlayBusy = true;
  $('lobby-msg').textContent = '';
  const startedAt = Date.now();
  const displayLabel = 'Guest' + check.name;
  showMatchmakingTransition(displayLabel);
  try {
    $('lobby-name').value = check.name;
    await enterLobby();
    if (!state.lobbyToken) {
      hideMatchmakingTransition();
      return;
    }
    await tapQuickPlay({ displayLabel, startedAt, transitionShown: true });
  } finally {
    guestPlayBusy = false;
  }
}
function tapPlayAsGuest() {
  if (state.account) return;
  const raw = String(($('lobby-name') && $('lobby-name').value) || '').trim();
  if (raw.startsWith('@')) {
    startGuestDirectTable(raw);
    return;
  }
  showGuestChoice();
}
function tapGuestGuided() {
  hideGuestChoice();
  if (window.GuidedTutorial) window.GuidedTutorial.start('landing');
}
let guestPlayBusy = false;
async function tapGuestRegular() {
  if (guestPlayBusy || enteringLobby || quickPlayBusy) return;
  if (state.account) return;
  guestPlayBusy = true;
  const btn = $('btn-guest-regular');
  if (btn) btn.disabled = true;
  $('lobby-msg').textContent = '';
  try {
    const typed = $('lobby-name').value.trim();
    if (!typed) $('lobby-name').value = defaultGuestPlayName();
    $('guest-choice').classList.add('hidden');
    await enterLobby();
    if (!state.lobbyToken) {
      showGuestChoice();
      return;
    }
    await tapQuickPlay();
  } finally {
    guestPlayBusy = false;
    if (btn) btn.disabled = false;
  }
}
function landingGo() {
  if (state.account) { signedInNameConfirmed = true; return enterLobby(); }
  if (!$('lobby-name').value.trim()) { $('lobby-name').focus(); return undefined; }
  if (!updateNamePreview()) { $('lobby-name').focus(); return undefined; }
  return enterLobby();
}
$('lobby-name').addEventListener('input', () => { if (!state.account) updateNamePreview(); });
$('btn-name-continue').onclick = () => {
  if (!updateNamePreview()) return;
  if (state.account) signedInNameConfirmed = true;
  hideNameConfirm(false);
  enterLobby();
};
$('btn-name-edit').onclick = () => hideNameConfirm(true);

// ----------------------------------------------------------- accounts
// Nov 29, 2026: optional email sign-in (a 6-digit code, no password), one
// permanent name, XP and levels. Guests keep playing exactly as before.
const AUTH_ERRORS = {
  'bad-email': 'authBadEmail', 'unknown-handle': 'authUnknownHandle', 'email-exists': 'authEmailExists', 'user-exists': 'authUserExists', 'rate-limited': 'authWait', 'mail-failed': 'authMailFailed',
  'expired': 'authExpired', 'no-code': 'authNoCode', 'too-many-tries': 'authNoCode',
  'name-taken': 'authNameTaken', 'name-short': 'authNameShort', 'name-long': 'authNameLong',
  'name-chars': 'authNameChars', 'name-reserved': 'authNameReserved', 'name-bot': 'nameIsBot',
  'dob-required': 'dobRequired', 'dob-invalid': 'dobInvalid', 'dob-underage': 'dobUnderage',
  'email-exists': 'accountEmailExists',
  'handle-chars': 'handleChars', 'handle-short': 'handleShort', 'handle-long': 'handleLong',
  'handle-reserved': 'handleReserved', 'handle-taken': 'handleTaken', 'handle-invalid': 'handleInvalid',
  'country-invalid': 'countryInvalid',
  'username-pass-required': 'usernamePassRequired',
  'username-change-wait': 'usernameChangeWait',
  'pin-invalid': 'pinInvalid', 'pin-mismatch': 'pinMismatch', 'invalid-credentials': 'pinBad',
  'pin-cooldown': 'pinCooldown', 'pin-locked': 'pinLocked', 'same-email': 'recoverSameEmail',
};
function parseDobClient(raw) {
  const s = String(raw || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return s;
}
function ageOnDateClient(dob, at = new Date()) {
  const parsed = parseDobClient(dob);
  if (!parsed) return null;
  const [y, mo, d] = parsed.split('-').map(Number);
  let age = at.getFullYear() - y;
  const month = at.getMonth() + 1;
  const day = at.getDate();
  if (month < mo || (month === mo && day < d)) age -= 1;
  return age;
}
function checkDobClient(raw) {
  if (raw == null || String(raw).trim() === '') return { error: 'dob-required' };
  const dob = parseDobClient(raw);
  if (!dob) return { error: 'dob-invalid' };
  const age = ageOnDateClient(dob);
  if (age == null || age < 0) return { error: 'dob-invalid' };
  if (age < 18) return { error: 'dob-underage' };
  return { ok: true, dateOfBirth: dob };
}
function authErrorText(res) {
  // Dec 13, 2026: a suspended email is told so in the player's language (the server sends { en, es }).
  if (res && res.error === 'suspended') return serverMsg(res);
  if (res && res.error === 'wrong-code') return t('authWrongCode').replace('{n}', String(res.triesLeft ?? 0));
  if (res && res.error === 'username-pass-required') return (res.message && res.message[lang === 'es' ? 'es' : 'en']) || t('usernamePassRequired');
  if (res && res.error === 'username-change-wait') {
    const date = res.nextUsernameChangeAt ? passDate(res.nextUsernameChangeAt) : '';
    return t('usernameChangeWait').replace('{date}', date);
  }
  return t((res && AUTH_ERRORS[res.error]) || 'authError');
}
const authState = { email: '', name: '', dateOfBirth: '', handle: '', country: '', recoverNewEmail: '' };
let accountPinEditing = false;
let accountPinMode = '';
function digitsOnly(el, max) {
  if (!el) return '';
  const next = String(el.value || '').replace(/\D/g, '').slice(0, max);
  if (el.value !== next) el.value = next;
  return next;
}
function authStep(id) {
  ['auth-signup', 'auth-signup-code', 'auth-email', 'auth-pin', 'auth-recover', 'auth-recover-code', 'auth-code', 'auth-name', 'auth-confirm', 'auth-appear-step'].forEach((x) => { if ($(x)) $(x).classList.toggle('hidden', x !== id); });
  $('auth-msg').textContent = '';
  const promoBox = $('auth-promo');
  if (promoBox) promoBox.classList.toggle('hidden', id === 'auth-appear-step' || id === 'auth-pin' || id === 'auth-recover' || id === 'auth-recover-code');
  fillPromoInputs();
  const input = $(id).querySelector('input');
  if (input) setTimeout(() => input.focus(), 0);
}
let oauthProvidersState = null;
async function refreshOAuthProviders() {
  const res = await fetch('/api/auth/providers').then((r) => r.json()).catch(() => null);
  const p = (res && res.providers) || { google: false, apple: false, facebook: false };
  oauthProvidersState = p;
  const any = !!(p.google || p.apple || p.facebook);
  if ($('auth-oauth')) $('auth-oauth').classList.toggle('hidden', !any);
  if ($('btn-oauth-google')) $('btn-oauth-google').classList.toggle('hidden', !p.google);
  if ($('btn-oauth-apple')) $('btn-oauth-apple').classList.toggle('hidden', !p.apple);
  if ($('btn-oauth-facebook')) $('btn-oauth-facebook').classList.toggle('hidden', !p.facebook);
  return p;
}
function openGuestSignUp(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (e && e.stopPropagation) e.stopPropagation();
  if ($('shop-panel')) $('shop-panel').classList.add('hidden');
  if ($('account-panel')) $('account-panel').classList.add('hidden');
  clearInterval(lobbyTimer);
  authState.pendingSignupName = '';
  if ($('auth-signup-name')) $('auth-signup-name').value = '';
  if ($('auth-signup-email')) $('auth-signup-email').value = '';
  show($('globby'));
  openAuth('auth-signup', 'signup');
}
if ($('lobby-guest-signup')) $('lobby-guest-signup').onclick = openGuestSignUp;
if ($('shop-guest-signup')) $('shop-guest-signup').onclick = openGuestSignUp;
if ($('create-guest-signup')) $('create-guest-signup').onclick = openGuestSignUp;
function openAuth(step, mode) {
  $('lobby-enter').classList.add('hidden');
  $('auth-box').classList.remove('hidden');
  const isSignUp = mode === 'signup' || step === 'auth-signup';
  const titleEl = $('auth-email-title');
  if (titleEl) {
    const key = isSignUp ? 'signUpTitle' : 'signInTitle';
    titleEl.dataset.i18n = key;
    titleEl.textContent = t(key);
  }
  if ($('btn-auth-lost-email')) $('btn-auth-lost-email').classList.toggle('hidden', isSignUp);
  if (isSignUp) {
    const hasName = !!authState.pendingSignupName;
    if ($('auth-signup-name')) $('auth-signup-name').value = authState.pendingSignupName || '';
    if ($('auth-signup-name-wrap')) $('auth-signup-name-wrap').classList.toggle('hidden', hasName);
    fillCountrySelect($('auth-signup-country'), authState.country || ($('auth-signup-country') && $('auth-signup-country').value));
  }
  authStep(step || (isSignUp ? 'auth-signup' : 'auth-email'));
  if (!oauthProvidersState) refreshOAuthProviders();
}
function closeAuth() {
  $('auth-box').classList.add('hidden');
  $('lobby-enter').classList.remove('hidden');
}
function renderAccount(me) {
  state.account = me && me.signedIn ? me.account : null;
  if (me) notePodium(me);
  state.membership = me && me.signedIn ? (me.membership || null) : null;
  state.pokerStatus = me && me.signedIn ? (me.poker || null) : null;
  state.pokerLeaderboard = me && me.pokerLeaderboard ? me.pokerLeaderboard : state.pokerLeaderboard;
  const a = state.account;
  if (!a) state.coins = state.coins && { ...state.coins, balance: 0, owned: [], equipped: null, history: [] };
  applyCardBack(savedBack());
  applyTable(savedTable());
  if ($('account-guest')) $('account-guest').classList.add('hidden');
  $('account-in').classList.toggle('hidden', !a);
  renderGuestPlayButton();
  if ($('lobby-enter')) $('lobby-enter').classList.toggle('is-signed-in', !!a);
  // Dec 31, 2026 (Dannel): no Play Now as a Guest on Home while signed in.
  if ($('btn-guide-guest')) $('btn-guide-guest').classList.toggle('hidden', !!a);
  const goBtn = $('btn-go-lobby');
  if (goBtn) {
    const key = 'goToLobby';
    goBtn.dataset.i18n = key;
    goBtn.textContent = t(key);
  }
  const nameInput = $('lobby-name');
  if (a) {
    const atName = ('@' + String(a.handle || a.name || '').replace(/^@/, ''));
    $('account-name').textContent = atName;
    $('account-level').textContent = String(a.level);
    $('account-xp').textContent = a.xp.toLocaleString();
    $('account-next').textContent = t('xpToNext').replace('{n}', (a.nextLevelAt - a.xp).toLocaleString()).replace('{l}', String(a.level + 1));
    $('account-xp-fill').style.width = `${Math.round((a.intoLevel / a.perLevel) * 100)}%`;
    nameInput.value = atName;
    nameInput.readOnly = true;
    nameInput.disabled = true;
    if (me.unlockedDecks) noteUnlockedDecks(me.unlockedDecks);
    if ($('name-preview')) $('name-preview').classList.add('hidden');
  } else {
    if (nameInput.readOnly || nameInput.disabled) nameInput.value = '';
    nameInput.readOnly = false;
    nameInput.disabled = false;
  }
  paintLandingPreview();
  if (state.coins) renderCoins();
}
async function refreshAccount() {
  const me = await fetch('/api/auth/me').then((r) => r.json()).catch(() => null);
  renderAccount(me);
  refreshCoins();
  if (me && !me.signedIn && me.needsName) openAuth('auth-name'); // verified, name not picked yet
  return me;
}
function renderXpGained(g) {
  const el = $('go-xp');
  if (!el) return;
  if (!g) { el.classList.add('hidden'); el.textContent = ''; return; }
  const key = g.reason === 'chinchon' ? 'xpChinchon' : g.reason === 'win' ? 'xpWin' : 'xpFinish';
  let text = `${t(key).replace('{n}', String(g.xp))} · ${t('levelWord')} ${g.level} (${Number(g.total).toLocaleString()} XP)`;
  if (g.levelUp) text += ` ${t('xpLevelUp').replace('{l}', String(g.level))}`;
  el.textContent = text;
  el.classList.remove('hidden');
}
function postMatchSummaryModel(input) {
  const signedIn = !!(input && input.signedIn);
  const gained = input && input.gained;
  const account = (input && input.account) || null;
  const xp = signedIn && gained && Number.isFinite(Number(gained.xp)) ? Math.max(0, Math.floor(Number(gained.xp))) : 0;
  const reason = signedIn && gained && gained.reason ? gained.reason : null;
  const total = signedIn
    ? Math.max(0, Math.floor(Number((account && account.xp) != null ? account.xp : (gained && gained.total)) || 0))
    : 0;
  const perLevel = (account && Number(account.perLevel)) || 1000;
  const level = signedIn
    ? Math.max(0, Math.floor(Number((account && account.level) != null ? account.level : (gained && gained.level)) || 0))
    : 0;
  const intoLevel = signedIn
    ? Math.max(0, Math.floor(Number((account && account.intoLevel) != null ? account.intoLevel : (total - level * perLevel)) || 0))
    : 0;
  const nextLevelAt = account && account.nextLevelAt != null ? Number(account.nextLevelAt) : (level + 1) * perLevel;
  const maxLevel = !!(signedIn && account && (account.maxLevel || account.atMaxLevel));
  const levelUp = !!(signedIn && gained && gained.levelUp);
  return { signedIn, guest: !signedIn, xp, reason, level, total, intoLevel, perLevel, nextLevelAt, maxLevel, levelUp };
}
window.__postMatchSummaryModel = postMatchSummaryModel;
function renderPostMatchSummary() {
  const model = postMatchSummaryModel(postMatchSummary || { signedIn: !!state.account, gained: null, account: state.account });
  const card = $('pm-card');
  if (card && card.classList) card.classList.toggle('level-up', !!model.levelUp);
  $('pm-title').textContent = t('postMatchTitle');
  $('pm-xp-earned').textContent = model.guest ? '0 XP' : `+${model.xp.toLocaleString()} XP`;
  const reasonEl = $('pm-xp-reason');
  if (model.guest) {
    reasonEl.textContent = '';
    $('pm-guest-note').classList.remove('hidden');
    $('pm-level-block').classList.add('hidden');
  } else {
    $('pm-guest-note').classList.add('hidden');
    $('pm-level-block').classList.remove('hidden');
    if (model.reason === 'chinchon') reasonEl.textContent = t('xpChinchonReason');
    else if (model.reason === 'win') reasonEl.textContent = t('xpWinReason');
    else if (model.reason === 'finish') reasonEl.textContent = t('xpFinishReason');
    else reasonEl.textContent = t('xpNone');
    $('pm-level').textContent = String(model.level);
    $('pm-total-xp').textContent = model.total.toLocaleString();
    const fill = $('pm-xp-fill');
    const bar = $('pm-xp-bar');
    const next = $('pm-xp-next');
    const maxEl = $('pm-max-level');
    if (model.maxLevel) {
      if (bar && bar.classList) bar.classList.add('hidden');
      if (next && next.classList) next.classList.add('hidden');
      if (maxEl && maxEl.classList) maxEl.classList.remove('hidden');
      if (maxEl) maxEl.textContent = t('postMatchMaxLevel');
    } else {
      if (bar && bar.classList) bar.classList.remove('hidden');
      if (next && next.classList) next.classList.remove('hidden');
      if (maxEl && maxEl.classList) maxEl.classList.add('hidden');
      const pct = model.perLevel > 0 ? Math.round((model.intoLevel / model.perLevel) * 100) : 0;
      if (fill && fill.style) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      if (next) next.textContent = t('xpToNext').replace('{n}', Math.max(0, model.nextLevelAt - model.total).toLocaleString()).replace('{l}', String(model.level + 1));
    }
    const up = $('pm-level-up');
    if (model.levelUp) {
      const msg = escapeHtml(t('xpLevelUp').replace('{l}', String(model.level)));
      up.innerHTML = `<span class="pm-level-up-badge">${levelBadgeSvg(model.level, { large: true })}</span><span class="pm-level-up-text">${msg}</span>`;
      up.classList.remove('hidden');
    } else {
      up.innerHTML = '';
      up.classList.add('hidden');
    }
  }
  $('btn-pm-lobby').textContent = t('backToLobbyCta');
}
if ($('btn-pm-lobby')) {
  $('btn-pm-lobby').onclick = () => {
    postMatchSummary = null;
    goToLobby();
  };
}
// ----------------------------------------------------------- coins + shop
// Dec 11, 2026: coins are bought with Stripe Checkout (test mode first) and
// spent here on decks, card backs and tables. The server owns every check:
// balance, price, ownership. Games give XP only, never coins.
function shopName(it) { return (it && (lang === 'es' ? it.es : it.en)) || ''; }
async function refreshCoins() {
  const c = await fetch('/api/coins').then((r) => r.json()).catch(() => null);
  state.coins = c && typeof c === 'object' ? c : null;
  if ($('solo-pane') && !$('solo-pane').classList.contains('hidden')) fillSoloBots();
  fillGameModes();
  if (state.coins && state.coins.enabled && state.account) {
    noteUnlockedDecks(state.coins.catalog.filter((x) => x.kind === 'deck' && x.open).map((x) => x.id));
    updateDeckLines();
  }
  renderCoins();
  return state.coins;
}
function renderCoins() {
  const c = state.coins;
  const on = !!(c && c.enabled);
  const line = $('coin-line');
  if (line) line.classList.toggle('hidden', !on || !state.account);
  const n = Number((c && c.balance) || 0).toLocaleString();
  if ($('coin-balance')) $('coin-balance').textContent = t('coinsBalance').replace('{n}', n);
  // Lobby player summary (Dec 24, 2026, Dannel): name, level and coins sit
  // together on the button that used to show coins alone. Tapping it opens
  // the shop. Guests see their display name, a Guest label, and Shop.
  const cb = $('btn-lobby-coins');
  if (cb) {
    const signed = !!state.account;
    const shownName = signed
      ? ('@' + String(state.account.handle || state.account.name || '').replace(/^@/, ''))
      : (typeof dn === 'function' && state.lobbyName
        ? dn({ name: state.lobbyName, guest: true })
        : (state.lobbyName || t('player')));
    const levelText = signed
      ? `${t('levelWord')} ${Number(state.account.level) || 0}`
      : t('guestWord');
    const coinText = signed ? t('coinsBalance').replace('{n}', n) : t('shopOpen');
    cb.classList.toggle('hidden', !on);
    cb.classList.toggle('guest', !signed);
    if ($('lobby-player-name')) $('lobby-player-name').textContent = shownName;
    if ($('lobby-player-handle')) {
      $('lobby-player-handle').textContent = '';
      $('lobby-player-handle').classList.add('hidden');
    }
    if ($('lobby-player-level')) {
      const lv = $('lobby-player-level');
      if (signed) {
        const n = Number(state.account.level) || 0;
        const crown = !!(state.account && (state.account.goldenCrown || wearsGoldenCrown(state.account.id)));
        const medal = crown ? '' : podiumMedalOf(state.account && state.account.id, state.account && state.account.podiumMedal);
        lv.innerHTML = levelBadgeSvg(n, { crown, medal });
        const label = levelAriaLabel(n, crown, medal);
        lv.setAttribute('aria-label', label);
        lv.setAttribute('title', label);
      } else {
        lv.innerHTML = '';
        lv.textContent = '';
        lv.removeAttribute('aria-label');
        lv.removeAttribute('title');
      }
      lv.classList.toggle('hidden', !signed);
    }
    if ($('lobby-guest-signup')) {
      $('lobby-guest-signup').textContent = t('signUpLink');
      $('lobby-guest-signup').classList.toggle('hidden', !on || signed);
    }
    cb.setAttribute('aria-label', t('lobbyPlayerOpenShop')
      .replace('{name}', shownName)
      .replace('{level}', levelText)
      .replace('{coins}', coinText));
  }
  const flip = $('btn-lobby-coin-flip');
  if (flip) {
    const amount = Number((c && c.balance) || 0);
    const amountText = state.account ? amount.toLocaleString() : '0';
    flip.classList.toggle('hidden', !on);
    const lobbyDigits = amountText.replace(/\D/g, '').length;
    flip.classList.toggle('digits-4', lobbyDigits >= 4);
    flip.classList.toggle('digits-5', lobbyDigits >= 5);
    if ($('lobby-coin-amount')) $('lobby-coin-amount').textContent = amountText;
    flip.setAttribute('aria-label', `${t('shopCoinFlip')}: ${amountText}`);
  }
  // R60: small note while the account still holds welcome coins.
  const bonus = on && state.account && c.signedIn ? Math.max(0, Number(c.bonusCoins) || 0) : 0;
  const bonusText = bonus > 0 ? t(bonus === 1 ? 'welcomeCoinNote' : 'welcomeCoinsNote').replace('{n}', bonus.toLocaleString()) : '';
  const bonusNote = $('coin-bonus-note');
  if (bonusNote) {
    bonusNote.textContent = bonusText;
    bonusNote.classList.toggle('hidden', !bonusText);
  }
  if (!on) setShopOpen(false);
  document.querySelectorAll('[data-open-shop]').forEach((b) => { b.disabled = !on; });
  applyCardBack(savedBack());
  applyTable(savedTable());
  // Signed in: the deck saved on the account wins (and is remembered here).
  applyDeckChoice(currentDeckPref(), !!(state.account && c && c.equipped && c.equipped.deck));
  if (shopIsOpen()) renderShop();
}
function shopMsg(key) { if ($('shop-msg')) $('shop-msg').textContent = key ? t(key) : ''; }
function shopEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
// Shop tabs (Dec 13, 2026, Dannel): one section at a time. Catalog kinds in
// public/deck-levels.js are 'deck', 'back', 'table', 'unlock' (Live Host: the
// "Host live tables up to 7 players" unlock, R54) and 'pack' (bundles).
// Dec 16, 2026 (Dannel): Coins is a yellow pill on its own row under the
// balance, with the buy buttons beside it (renderShopCoins). The tabs below
// start with the Pass.
const SHOP_TABS = [
  { id: 'pass', key: 'shopTabPass' },
  { id: 'deck', key: 'shopTabDecks' },
  { id: 'back', key: 'shopTabBacks' },
  { id: 'table', key: 'shopTabTables' },
  { id: 'unlock', key: 'shopTabLiveHost' },
  // Bundles are off sale (R58).
  { id: 'pack', key: 'shopTabBundles' },
];
// The tabs that have something to show, in order. A tab with no items is hidden.
function shopTabsAvailable(c) {
  if (!c) return [];
  // The Pass tab shows whenever coins are on (the shop is hidden when coins are off).
  return SHOP_TABS.filter((tb) => (tb.id === 'pass' ? !!c.enabled
    : (c.catalog || []).some((it) => it.kind === tb.id))).map((tb) => tb.id);
}
// Which tab a freshly opened shop shows: the context's kind (e.g. card backs
// from the back button), otherwise Decks or the first tab that has items.
function shopDefaultTab(want, tabs) {
  if (want && tabs.includes(want)) return want;
  if (tabs.includes('deck')) return 'deck';
  return tabs[0] || null;
}
// The Coins pill and the coin packs beside it, under "You have N coins"
// (#shop-coin-row), with the test-mode and welcome-coins notes just under.
function renderShopCoins(c, box) {
  const row = $('shop-coin-packs');
  if (row) row.textContent = '';
  const packs = Array.isArray(c.packs) ? c.packs : [];
  if (c.signedIn && c.buyEnabled && packs.length && row) {
    for (const p of packs) {
      const b = shopEl('button', 'small primary', t('shopPackLine').replace('{coins}', p.coins.toLocaleString()).replace('{price}', p.price));
      b.type = 'button';
      b.setAttribute('aria-label', `${t('shopPacks')}: ${b.textContent}`);
      b.addEventListener('click', () => buyPack(p.id, b));
      row.appendChild(b);
    }
    if (c.testMode) box.appendChild(shopEl('p', 'dim shop-test', t('shopTestMode')));
  } else if (c.signedIn && !c.buyEnabled && packs.length) {
    box.appendChild(shopEl('p', 'dim', t('shopBuyOff')));
  }
  const coinRow = $('shop-coin-row');
  if (coinRow) coinRow.classList.toggle('hidden', !(row && row.childNodes.length));
  // R60: welcome coins note.
  const bonus = c.signedIn ? Math.max(0, Number(c.bonusCoins) || 0) : 0;
  if (bonus > 0) {
    const note = shopEl('p', 'coin-bonus-note', t(bonus === 1 ? 'welcomeCoinNote' : 'welcomeCoinsNote').replace('{n}', bonus.toLocaleString()));
    note.id = 'shop-coin-bonus';
    box.appendChild(note);
  }
}
function selectShopTab(id, focus) {
  state.shopTab = id;
  renderShop();
  if (focus) { const b = document.getElementById(`shop-tab-${id}`); if (b) b.focus(); }
}
function accountIsOpen() {
  const panel = $('account-panel');
  return !!(panel && !panel.classList.contains('hidden'));
}
function renderShopHeader(c) {
  const signed = !!(state.account && c && c.signedIn);
  const back = $('btn-shop-back');
  if (back) back.setAttribute('aria-label', t('shopBack'));
  const panel = $('shop-panel');
  if (panel) panel.setAttribute('aria-label', t('shopOpen'));
  const badgeNum = $('shop-level-num');
  const badgeWord = $('shop-level-word');
  if (badgeNum && badgeWord) {
    if (signed) {
      badgeNum.textContent = String(Number(state.account.level) || 0);
      badgeWord.textContent = t('levelWord');
    } else {
      badgeNum.textContent = t('guestWord');
      badgeWord.textContent = '';
    }
    $('shop-level-badge').classList.toggle('guest', !signed);
  }
  const amount = Number((c && c.balance) || 0);
  const amountText = signed ? amount.toLocaleString() : '0';
  if ($('shop-coin-amount')) {
    $('shop-coin-amount').textContent = amountText;
    const coin = $('shop-coin-flip');
    if (coin) {
      const shopDigits = amountText.replace(/\D/g, '').length;
      coin.classList.toggle('digits-4', shopDigits >= 4);
      coin.classList.toggle('digits-5', shopDigits >= 5);
      coin.setAttribute('aria-label', `${t('shopCoinFlip')}: ${amountText}`);
    }
  }
  const link = $('shop-account-link');
  if (link) {
    const name = signed
      ? ('@' + String(state.account.handle || state.account.name || '').replace(/^@/, ''))
      : (typeof dn === 'function' && state.lobbyName ? dn({ name: state.lobbyName, guest: true }) : (state.lobbyName || t('guestWord')));
    link.textContent = name;
    link.setAttribute('aria-label', `${t('accountOpen')}: ${name}`);
  }
  if ($('shop-guest-signup')) {
    $('shop-guest-signup').textContent = t('signUpLink');
    $('shop-guest-signup').classList.toggle('hidden', signed);
  }
  const bal = $('shop-balance');
  if (bal) bal.classList.remove('hidden');
}
function membershipLine() {
  if (state.account && state.account.admin) return t('accountAdmin');
  const m = state.membership || (state.coins && state.coins.pass) || {};
  if (m.active) return t('accountMember');
  return t('accountFree');
}
function accountOwnedGroups() {
  const c = state.coins || {};
  const catalog = Array.isArray(c.catalog) ? c.catalog : [];
  const owned = new Set(Array.isArray(c.owned) ? c.owned : []);
  const groups = [
    { kind: 'deck', key: 'shopTabDecks' },
    { kind: 'back', key: 'shopTabBacks' },
    { kind: 'table', key: 'shopTabTables' },
  ];
  const out = [];
  for (const g of groups) {
    const names = catalog.filter((it) => it.kind === g.kind && it.price > 0 && owned.has(it.id)).map((it) => shopName(it));
    if (names.length) out.push({ label: t(g.key), names });
  }
  const pass = (state.membership && state.membership.active) || (c.pass && c.pass.active);
  if (pass) out.push({ label: t('shopTabPass'), names: [t('accountMember')] });
  const extras = catalog.filter((it) => it.kind === 'unlock' && it.price > 0 && owned.has(it.id)).map((it) => shopName(it));
  if (extras.length) out.push({ label: t('shopTabLiveHost'), names: extras });
  return out;
}
function accountItemCountLabel(n) {
  if (n === 1) return t('accountItemCountOne');
  return t('accountItemCount').replace('{n}', String(n));
}
function renderAccountItems(signed) {
  const box = $('account-items-body');
  const wrap = $('account-items');
  if (!box || !wrap) return;
  wrap.classList.toggle('hidden', !signed);
  box.textContent = '';
  if (!signed) return;
  const groups = accountOwnedGroups();
  const count = groups.reduce((n, g) => n + g.names.length, 0);
  if (!count) {
    box.appendChild(shopEl('span', 'dim', t('accountNoItems')));
    return;
  }
  const details = shopEl('details', 'account-assets');
  details.appendChild(shopEl('summary', 'account-assets-summary', accountItemCountLabel(count)));
  for (const g of groups) {
    const row = shopEl('div', 'account-item-row');
    row.appendChild(shopEl('b', 'account-item-kind', g.label));
    const chips = shopEl('div', 'account-item-chips');
    for (const name of g.names) chips.appendChild(shopEl('span', 'account-item-chip', name));
    row.appendChild(chips);
    details.appendChild(row);
  }
  box.appendChild(details);
}
let accountCountryEditing = false;
function renderAccountPin(signed, a) {
  const row = $('account-pin-row');
  if (row) row.classList.toggle('hidden', !signed);
  if (!signed) return;
  const set = !!(a && a.pinSet);
  if ($('account-detail-pin')) $('account-detail-pin').textContent = set ? `•••• (${t('pinIsSet')})` : t('pinNotSet');
  if ($('btn-account-pin-set')) $('btn-account-pin-set').classList.toggle('hidden', set || accountPinEditing);
  if ($('btn-account-pin-change')) $('btn-account-pin-change').classList.toggle('hidden', !set || accountPinEditing);
  if ($('btn-account-pin-remove')) $('btn-account-pin-remove').classList.toggle('hidden', !set || accountPinEditing);
  const form = $('account-pin-form');
  if (form) form.classList.toggle('hidden', !accountPinEditing);
  const removing = accountPinMode === 'remove';
  if ($('account-pin-current')) $('account-pin-current').classList.toggle('hidden', !(accountPinEditing && (set || removing)));
  if ($('account-pin-input')) $('account-pin-input').classList.toggle('hidden', removing);
  if ($('account-pin-confirm')) $('account-pin-confirm').classList.toggle('hidden', removing);
}
function openAccountPinForm(mode) {
  accountPinEditing = true;
  accountPinMode = mode;
  ['account-pin-current', 'account-pin-input', 'account-pin-confirm'].forEach((id) => { if ($(id)) $(id).value = ''; });
  if ($('account-pin-msg')) $('account-pin-msg').textContent = '';
  renderAccountModal();
  const focusId = mode === 'set' ? 'account-pin-input' : 'account-pin-current';
  if ($(focusId)) $(focusId).focus();
}
function renderAccountModal() {
  const signed = !!state.account;
  const a = state.account || {};
  const usernameShown = signed && (a.handle || a.name) ? ('@' + String(a.handle || a.name || '').replace(/^@/, '')) : (state.lobbyName ? dn({ name: state.lobbyName, guest: true }) : t('guestWord'));
  if ($('account-detail-name')) $('account-detail-name').textContent = usernameShown;
  const usernameRow = $('account-username-row');
  if (usernameRow) usernameRow.classList.toggle('hidden', false);
  const canEditUsername = signed && !!a.canChangeUsername;
  if ($('account-username-input')) {
    $('account-username-input').classList.toggle('hidden', !canEditUsername);
    if (document.activeElement !== $('account-username-input')) {
      $('account-username-input').value = signed && a.name ? String(a.name).replace(/^@/, '') : '';
    }
  }
  if ($('btn-account-username-save')) $('btn-account-username-save').classList.toggle('hidden', !canEditUsername);
  const usernameNote = $('account-username-note');
  if (usernameNote) {
    let note = '';
    if (signed && !canEditUsername && a.nextUsernameChangeAt) {
      note = t('usernameNextChange').replace('{date}', passDate(a.nextUsernameChangeAt));
    }
    usernameNote.textContent = note;
    usernameNote.classList.toggle('hidden', !note);
  }
  const year = signed && Number.isInteger(Number(a.birthYear)) && String(a.birthYear).length === 4 ? String(a.birthYear) : '';
  if ($('account-birth-year-row')) $('account-birth-year-row').classList.toggle('hidden', !year);
  if ($('account-detail-birth-year')) $('account-detail-birth-year').textContent = year;
  const countryRow = $('account-country-row');
  if (countryRow) countryRow.classList.toggle('hidden', !signed);
  const hasCountry = !!(signed && a.country);
  const countryEditing = signed && (!hasCountry || accountCountryEditing);
  fillCountrySelect($('account-country-input'), signed ? (a.country || '') : '');
  if ($('account-country-input')) $('account-country-input').classList.toggle('hidden', !countryEditing);
  const C = countriesApi();
  if ($('account-detail-country')) {
    $('account-detail-country').textContent = hasCountry && C ? `${C.flagEmoji(a.country)} ${C.countryName(a.country, lang)}` : '';
    $('account-detail-country').classList.toggle('hidden', !hasCountry || countryEditing);
  }
  if ($('btn-account-country-save')) {
    $('btn-account-country-save').classList.toggle('hidden', !signed);
    $('btn-account-country-save').textContent = countryEditing ? t('handleSave') : t('editBtn');
    $('btn-account-country-save').dataset.mode = countryEditing ? 'save' : 'edit';
  }
  if ($('account-detail-email')) $('account-detail-email').textContent = signed ? String(a.emailFull || a.email || t('accountNotProvided')) : t('accountNotProvided');
  renderAccountPin(signed, a);
  if ($('account-detail-membership')) $('account-detail-membership').textContent = signed ? membershipLine() : t('guestWord');
  renderAccountItems(signed);
  if ($('account-guest-note')) $('account-guest-note').classList.toggle('hidden', signed);
  if ($('btn-account-signin')) $('btn-account-signin').classList.toggle('hidden', signed);
  if ($('btn-account-back')) $('btn-account-back').setAttribute('aria-label', t('shopOpen'));
}
function setAccountOpen(open) {
  const panel = $('account-panel');
  if (!panel) return;
  if (open) { accountCountryEditing = false; accountPinEditing = false; accountPinMode = ''; renderAccountModal(); }
  panel.classList.toggle('hidden', !open);
  if (open) { const back = $('btn-account-back'); if (back) back.focus(); }
}
function renderShop() {
  const c = state.coins;
  const box = $('shop-body');
  if (!box || !c) return;
  // Keep keyboard focus on the tab being used across the re-render.
  const focused = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('role') === 'tab'
    ? document.activeElement.id : null;
  box.textContent = '';
  if ($('shop-balance')) renderShopHeader(c);
  renderShopCoins(c, box);
  renderShopPromo();

  // Tabs. The chosen tab is kept while the shop stays open, so a purchase or
  // Use does not jump back to the default.
  const tabs = shopTabsAvailable(c);
  if (!tabs.includes(state.shopTab)) state.shopTab = shopDefaultTab(null, tabs);
  const active = state.shopTab;
  const bar = shopEl('div', 'shop-tabs');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', t('shopTabsLabel'));
  for (const id of tabs) {
    const tb = SHOP_TABS.find((x) => x.id === id);
    const b = shopEl('button', 'shop-tab' + (id === active ? ' active' : ''), t(tb.key));
    b.type = 'button';
    b.id = `shop-tab-${id}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', id === active ? 'true' : 'false');
    b.setAttribute('aria-controls', 'shop-tabpanel');
    b.tabIndex = id === active ? 0 : -1;
    b.addEventListener('click', () => selectShopTab(id, false));
    b.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(id);
      let next = null;
      if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
      else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (e.key === 'Home') next = tabs[0];
      else if (e.key === 'End') next = tabs[tabs.length - 1];
      if (next) { e.preventDefault(); selectShopTab(next, true); }
    });
    bar.appendChild(b);
  }
  box.appendChild(bar);
  const panel = shopEl('div', 'shop-tabpanel');
  panel.id = 'shop-tabpanel';
  panel.setAttribute('role', 'tabpanel');
  if (active) panel.setAttribute('aria-labelledby', `shop-tab-${active}`);

  if (active === 'pass') {
    renderPassTab(panel, c);
  } else if (active) {
    // One catalog kind.
    const list = shopEl('div', 'shop-list');
    const eq = { ...(c.equipped || {}) };
    // While hosting a waiting room, the deck "in use" is the table's deck.
    if (state.hostPicksDeck && state.roomDeckShown) eq.deck = state.roomDeckShown;
    for (const it of c.catalog) if (it.kind === active) list.appendChild(shopItemCard(it, c, eq));
    panel.appendChild(list);
    if (!c.signedIn) panel.appendChild(shopEl('p', 'dim', t('shopSignIn')));
    fillClassicThumbs();
  }
  box.appendChild(panel);

  // History.
  if (c.signedIn && Array.isArray(c.history) && c.history.length) {
    box.appendChild(shopEl('h4', '', t('shopHistory')));
    const ul = shopEl('ul', 'shop-history');
    for (const h of c.history) {
      const when = new Date(h.at).toLocaleDateString(lang === 'es' ? 'es' : 'en-GB');
      const promoHist = String(h.note || h.ref || '').startsWith('promo_code:');
      ul.appendChild(shopEl('li', '', `${when} · ${t(promoHist ? 'shopType_promo' : 'shopType_' + h.type)} ${h.amount > 0 ? '+' : ''}${h.amount.toLocaleString()} → ${h.balanceAfter.toLocaleString()}`));
    }
    box.appendChild(ul);
  }
  // The Have a code bar already redeems promo and full-access codes, so the
  // older access-code toggle stays hidden whenever that bar is on the sheet.
  if (c.signedIn && !c.fullAccess && !$('shop-promo')) {
    const codeWrap = shopEl('div', 'shop-code-wrap');
    const toggle = shopEl('button', 'link-btn dim-link shop-code-toggle', t('shopHaveCode'));
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', state.shopCodeOpen ? 'true' : 'false');
    toggle.addEventListener('click', () => {
      state.shopCodeOpen = !state.shopCodeOpen;
      renderShop();
      if (state.shopCodeOpen) {
        const inp = $('shop-code-input');
        if (inp) inp.focus();
      }
    });
    codeWrap.appendChild(toggle);
    if (state.shopCodeOpen) {
      const form = shopEl('form', 'shop-code-form');
      const inp = document.createElement('input');
      inp.id = 'shop-code-input';
      inp.type = 'text';
      inp.className = 'shop-code-input';
      inp.placeholder = t('shopCodePlaceholder');
      inp.autocomplete = 'off';
      inp.spellcheck = false;
      inp.maxLength = 16;
      const btn = shopEl('button', 'small shop-code-btn', t('shopCodeApply'));
      btn.type = 'submit';
      form.appendChild(inp);
      form.appendChild(btn);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = inp.value.trim();
        if (code) redeemAccessCode(code, btn);
      });
      codeWrap.appendChild(form);
    }
    box.appendChild(codeWrap);
  }
  renderShopFootnotes();
  if (focused) { const f = document.getElementById(focused); if (f) f.focus(); }
}
function renderShopFootnotes() {
  const rules = $('shop-rules');
  if (rules) rules.textContent = t('shopRules');
  const label = document.querySelector('#shop-support [data-i18n="shopSupportLabel"]');
  if (label) label.textContent = t('shopSupportLabel');
  const supLink = $('shop-support-link');
  if (supLink) {
    supLink.textContent = t('shopSupportEmail');
    supLink.href = `mailto:${t('shopSupportEmail')}`;
  }
}
// R55 (Dec 13, 2026, Dannel): shop deck preview. Four cards in the deck's own
// art: the joker (the wild, 1 de Oros; this game has no separate joker card),
// another 1 (Bastos), a 7 (Copas) and a king (rey, 12, Espadas).
const DECK_SAMPLE_CARDS = [
  { id: 'ds-joker', rank: 1, suit: 'Oros' }, { id: 'ds-1', rank: 1, suit: 'Bastos' },
  { id: 'ds-7', rank: 7, suit: 'Copas' }, { id: 'ds-12', rank: 12, suit: 'Espadas' },
];
// The same face markup the table uses (cardFaceHtml), but for the deck being
// previewed rather than the deck of the current game.
function deckFaceClass(deck, card) {
  const suit = String(card.suit || '').toLowerCase();
  const wild = !!(window.__isWild && window.__isWild(card));
  return suit + (wild ? ' has-wild' : '') + (ART_DECKS[deck] ? ' sg' : '');
}
function deckFaceHtml(deck, card) {
  const wild = !!(window.__isWild && window.__isWild(card));
  if (ART_DECKS[deck]) {
    const suit = SG_SUIT_FILE[card.suit];
    const nn = card.rank < 10 ? '0' + card.rank : String(card.rank);
    const bust = deck === 'hispania' ? '?v=20261223c' : '';
    const sgSrc = `/decks/${deck}/${nn}-${suit}.webp${bust}`;
    return `<img class="sg-face${typeof sgLoaded !== 'undefined' && sgLoaded.has(sgSrc) ? ' loaded' : ''}" alt="${escapeHtml(card.rank + ' de ' + card.suit)}" src="${sgSrc}" draggable="false">` +
      (wild ? '<span class="wild" title="wild (1 de Oros)">\u2605</span>' : '');
  }
  if (wild) return marcaFaceHtml();
  return `<span class="rank">${card.rank}</span><span class="emblem-wrap">${suitEmblem(card.suit)}</span>`;
}
function setDeckPreview(card, btn, on) {
  card.classList.toggle('preview-open', on);
  btn.setAttribute('aria-expanded', on ? 'true' : 'false');
}
function closeDeckPreviews() {
  document.querySelectorAll('.shop-item.preview-open, .shop-item.preview-pinned').forEach((c) => {
    c.classList.remove('preview-open', 'preview-pinned');
    const b = c.querySelector('.deck-preview-btn');
    if (b) b.setAttribute('aria-expanded', 'false');
  });
}
// A tap pins the sample open; a tap anywhere else closes it.
document.addEventListener('click', (e) => {
  if (!(e.target.closest && e.target.closest('.deck-preview-btn'))) {
    document.querySelectorAll('.shop-item.preview-pinned').forEach((c) => c.classList.remove('preview-pinned'));
    document.querySelectorAll('.shop-item.preview-open').forEach((c) => {
      if (c.matches(':hover') && c.querySelector('.deck-preview-btn:hover')) return;
      c.classList.remove('preview-open');
      const b = c.querySelector('.deck-preview-btn');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('.shop-item.preview-open')) { closeDeckPreviews(); e.stopPropagation(); } }, true);

function shopDescKey(id) { return 'shopDesc_' + String(id || '').replace(/-/g, '_'); }
function shopItemDesc(it) {
  if (!it || (it.kind !== 'back' && it.kind !== 'table' && it.kind !== 'deck')) return '';
  const key = shopDescKey(it.id);
  const text = t(key);
  return text && text !== key ? text : '';
}
// Paid catalog items the Premier Pass covers, summed from the live catalog
// (never a hardcoded total). 1 coin is about $0.01.
const PASS_COVERED_KINDS = ['deck', 'back', 'table', 'unlock'];
function passBuySeparately(catalog) {
  const list = Array.isArray(catalog) && catalog.length ? catalog
    : (window.ChinchonShop && window.ChinchonShop.CATALOG) || [];
  const paid = list.filter((it) => PASS_COVERED_KINDS.includes(it.kind) && Number(it.price) > 0);
  const coins = paid.reduce((s, it) => s + Number(it.price), 0);
  const byKind = {};
  for (const k of PASS_COVERED_KINDS) {
    byKind[k] = paid.filter((it) => it.kind === k).reduce((s, it) => s + Number(it.price), 0);
  }
  const dollars = window.ChinchonShop && window.ChinchonShop.dollars
    ? window.ChinchonShop.dollars(coins)
    : '$' + (coins / 100).toFixed(2);
  return { paid, coins, byKind, dollars };
}
function shopItemCard(it, c, eq) {
  const card = shopEl('div', `shop-item shop-kind-${it.kind}${it.owned || it.open ? ' owned' : ''}`);
  card.dataset.item = it.id;
  // Deck art is fetched only now, when the shop is open (never on page load).
  if (it.kind === 'deck') {
    // R55 (Dec 13, 2026): the deck picture is a preview button. Hover (mouse),
    // keyboard focus or a tap shows 4 sample cards in this deck's own art.
    const th = shopEl('button', it.id === 'classic' ? 'deck-thumb deck-thumb-classic shop-thumb deck-preview-btn' : 'deck-thumb shop-thumb deck-preview-btn');
    th.type = 'button';
    th.setAttribute('aria-label', t('deckPreviewLabel'));
    th.setAttribute('aria-expanded', 'false');
    // Dec 16, 2026 (Dannel): Classic showed a blank card; it wears its brand-mark wild.
    // Art decks use the real 1 de Oros face from the deck folder so Stained Glass
    // never sits as an empty cream rectangle while a tiny preview loads.
    if (it.id === 'classic') th.innerHTML = MARCA_SMALL + '<span class="dt-horizon"></span>';
    else {
      th.classList.add('deck-thumb-art');
      const img = document.createElement('img');
      img.alt = ''; img.width = 40; img.height = 66;
      img.decoding = 'async';
      const bust = it.id === 'hispania' ? '?v=20261223c' : '';
      img.src = `/decks/${it.id}/01-oros.webp${bust}`;
      img.addEventListener('error', () => {
        if (img.dataset.fallback) return;
        img.dataset.fallback = '1';
        img.src = `/decks/${it.id}/preview.webp${bust}`;
      });
      th.appendChild(img);
    }
    th.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation(); // never reaches Buy / Use
      const open = card.classList.contains('preview-open');
      closeDeckPreviews();
      if (!open) { setDeckPreview(card, th, true); card.classList.add('preview-pinned'); }
    });
    th.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') setDeckPreview(card, th, true); });
    th.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !card.classList.contains('preview-pinned')) setDeckPreview(card, th, false); });
    th.addEventListener('focus', () => { if (th.matches(':focus-visible')) setDeckPreview(card, th, true); });
    th.addEventListener('blur', () => { if (!card.classList.contains('preview-pinned')) setDeckPreview(card, th, false); });
    card.appendChild(th);
    const sample = shopEl('div', 'deck-sample');
    sample.setAttribute('role', 'img');
    sample.setAttribute('aria-label', t('deckPreviewLabel'));
    sample.innerHTML = DECK_SAMPLE_CARDS.map((c) => `<span class="ds-card card ${deckFaceClass(it.id, c)}">${deckFaceHtml(it.id, c)}</span>`).join('');
    card.appendChild(sample);
  } else if (it.kind === 'back') {
    const sw = shopEl('span', `shop-thumb shop-back-swatch shop-back-${it.id}`);
    sw.setAttribute('aria-hidden', 'true');
    card.appendChild(sw);
  } else if (it.kind === 'table') {
    const sw = shopEl('span', `shop-thumb shop-felt-swatch shop-felt-${it.id}`);
    sw.setAttribute('aria-hidden', 'true');
    card.appendChild(sw);
  }
  card.appendChild(shopEl('b', 'shop-name', shopName(it)));
  const desc = shopItemDesc(it);
  if (desc) card.appendChild(shopEl('span', 'dim shop-includes shop-desc', desc));
  if (it.kind === 'unlock') card.appendChild(shopEl('span', 'dim shop-includes', t(it.id === 'more-bots' ? 'shopMoreBotsNote' : it.id === 'game-modes' ? 'shopGameModesNote' : 'shopUnlockNote')));
  if (it.kind === 'pack') {
    const names = it.items.map((i) => shopName(c.catalog.find((x) => x.id === i))).join(', ');
    card.appendChild(shopEl('span', 'dim shop-includes', t('shopPackIncludes').replace('{items}', names)));
  }
  const act = shopEl('div', 'shop-act');
  if (it.kind === 'unlock' && it.open) {
    // An unlock is owned for good; there is nothing to "use" (#25 muted badge).
    act.appendChild(shopEl('span', 'shop-owned-badge', it.viaPass ? t('passIncluded') : t('shopOwned')));
  } else if (it.kind !== 'pack' && it.open) {
    if (eq[it.kind] === it.id) act.appendChild(shopEl('span', 'shop-inuse', t('shopInUse')));
    else if (state.account || it.free) {
      const b = shopEl('button', 'small', t('shopUse'));
      b.type = 'button';
      b.addEventListener('click', () => useItem(it));
      act.appendChild(b);
    }
    act.appendChild(shopEl('span', 'dim', it.free ? t('shopFree') : it.viaPass ? t('passIncluded') : t('shopOwned')));
  } else if (it.kind === 'pack' && it.owned) {
    act.appendChild(shopEl('span', 'dim', t('shopOwned')));
  } else {
    const b = shopEl('button', 'small primary', t('buyForCoins').replace('{n}', it.price.toLocaleString()));
    b.type = 'button';
    b.disabled = !c.signedIn;
    b.addEventListener('click', () => buyItem(it.id, b));
    act.appendChild(b);
    const short = it.price - Number(c.balance || 0);
    if (c.signedIn && short > 0) act.appendChild(shopEl('span', 'dim shop-short', t('shopNeedMore').replace('{n}', short.toLocaleString())));
  }
  card.appendChild(act);
  return card;
}
// R59: the Pass tab. Status and renewal/end date, buy, or manage/cancel in
// Stripe's billing portal.
function passDate(ms) {
  return new Date(Number(ms)).toLocaleDateString(lang === 'es' ? 'es' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}
function renderPassCompare(c) {
  const box = shopEl('div', 'pass-compare');
  box.id = 'pass-compare';
  box.appendChild(shopEl('h4', 'pass-compare-title', t('passCompareTitle')));
  const ul = shopEl('ul', 'pass-compare-list');
  for (const key of ['passCompareDecks', 'passCompareBacks', 'passCompareFelts', 'passCompareModes', 'passCompareExtras', 'passCompareBots', 'passCompareRedHot', 'passCompareUsername']) {
    ul.appendChild(shopEl('li', '', t(key)));
  }
  box.appendChild(ul);
  return box;
}
function renderPassTab(panel, c) {
  const ps = c.pass || {};
  // Dec 23, 2026 (Dannel): price and Get the pass sit directly under the shop tabs.
  const card = shopEl('div', 'shop-item pass-card');
  card.appendChild(shopEl('h4', 'pass-card-title', t('passTitle')));
  card.appendChild(shopEl('span', 'pass-price', t('passPriceLine').replace('{price}', ps.price || '$8.99')));
  const act = shopEl('div', 'shop-act');
  if (ps.active) {
    card.appendChild(shopEl('span', 'shop-inuse pass-status', t('passActiveLifetime')));
  } else if (c.signedIn && ps.status === 'ended') {
    card.appendChild(shopEl('span', 'dim pass-status', t('passEnded')));
  }
  if (!ps.active) {
    const b = shopEl('button', 'small primary', t('passGet'));
    b.type = 'button';
    b.disabled = !c.signedIn || !ps.buyEnabled;
    b.addEventListener('click', () => passGo('/api/pass/checkout', b));
    act.appendChild(b);
  }
  if (c.signedIn && ps.canManage && (ps.active || ps.status === 'ended')) {
    const m = shopEl('button', 'small', t('passManage'));
    m.type = 'button';
    m.addEventListener('click', () => passGo('/api/pass/portal', m));
    act.appendChild(m);
  }
  card.appendChild(act);
  panel.appendChild(card);
  if (ps.canManage && ps.active) panel.appendChild(shopEl('p', 'dim pass-note', t('passManageNote')));
  if (!c.signedIn) panel.appendChild(shopEl('p', 'dim pass-note', t('passSignIn')));
  else if (!ps.active && !ps.buyEnabled) panel.appendChild(shopEl('p', 'dim pass-note', t('passBuyOff')));
  else if (c.testMode && !ps.active) panel.appendChild(shopEl('p', 'dim shop-test pass-note', t('shopTestMode')));
  panel.appendChild(renderPassCompare(c));
}
async function passGo(url, btn) {
  shopMsg('');
  btn.disabled = true;
  const res = await postJson(url, {}).then((r) => r.json()).catch(() => null);
  btn.disabled = false;
  if (res && res.ok && res.url) { window.location.href = res.url; return; }
  shopMsg(res && res.error === 'not-signed-in' ? 'passSignIn' : res && (res.error === 'buying-not-set-up' || res.error === 'pass-sandbox-only') ? 'passBuyOff' : 'shopError');
}

async function buyPack(pack, btn) {
  shopMsg('');
  btn.disabled = true;
  const res = await postJson('/api/coins/checkout', { pack }).then((r) => r.json()).catch(() => null);
  btn.disabled = false;
  if (res && res.ok && res.url) { window.location.href = res.url; return; }
  shopMsg(res && res.error === 'not-signed-in' ? 'shopSignIn' : res && res.error === 'buying-not-set-up' ? 'shopBuyOff' : 'shopError');
}
async function redeemAccessCode(code, btn) {
  shopMsg('');
  btn.disabled = true;
  const res = await postJson('/api/shop/redeem', { code }).then((r) => r.json()).catch(() => null);
  btn.disabled = false;
  if (!res || !res.ok) {
    const err = res && (res.error || res.code);
    shopMsg(
      err === 'code-used' ? 'shopCodeUsed'
        : err === 'already-full-access' ? 'shopCodeAlready'
        : err === 'too-many-tries' ? 'shopCodeTooMany'
        : err === 'not-signed-in' ? 'shopSignIn'
        : err === 'invalid-code' || err === 'invalid' ? 'shopCodeInvalid'
        : err === 'already-redeemed' ? 'promoAlready'
        : err === 'disabled' ? 'promoDisabled'
        : 'shopError'
    );
    return;
  }
  state.shopCodeOpen = false;
  if (res.catalog) {
    state.coins = res;
    noteUnlockedDecks(res.catalog.filter((x) => x.kind === 'deck' && x.open).map((x) => x.id));
  }
  await refreshAccount();
  await refreshCoins();
  renderCoins();
  renderQuickPlay();
  if (shopIsOpen()) renderShop();
  if (res.kind === 'promo') {
    if ($('shop-msg')) $('shop-msg').textContent = promoSuccessText(res);
  } else {
    shopMsg('shopCodeOk');
  }
}
async function buyItem(item, btn) {
  shopMsg('');
  btn.disabled = true;
  const res = await postJson('/api/shop/buy', { item }).then((r) => r.json()).catch(() => null);
  btn.disabled = false;
  if (!res || !res.ok) { shopMsg(res && res.error === 'not-enough-coins' ? 'shopNotEnough' : res && res.error === 'not-signed-in' ? 'shopSignIn' : 'shopError'); return; }
  state.coins = res;
  noteUnlockedDecks(res.catalog.filter((x) => x.kind === 'deck' && x.open).map((x) => x.id));
  renderCoins();
  renderQuickPlay();
  playSound('tap');
}
async function useItem(it) {
  shopMsg('');
  const ok = await equipItem(it.kind, it.id);
  if (!ok) { shopMsg('shopError'); return; }
  if (it.kind === 'deck') {
    applyDeckChoice(it.id, true);
    // The host's deck is used by the whole table: while the room is still
    // waiting, using a deck here also picks it for the table.
    if (state.code && state.seatId && state.hostPicksDeck) {
      const res = await postJson('/api/room/deck', { code: state.code, seat: state.seatId, deck: it.id }).then((r) => r.json()).catch(() => null);
      if (res && res.ok) { noteCardDeck(res.cardDeck); state.roomDeckShown = res.cardDeck; updateDeckLines(); }
    }
  }
  renderCoins();
}
function shopIsOpen() { const p = $('shop-panel'); return !!p && !p.classList.contains('hidden'); }
const PROMO_STORE = 'chinchon-promo';
function normPromoInput(raw) { return String(raw || '').trim(); }
function rememberedPromo() {
  try { return normPromoInput(sessionStorage.getItem(PROMO_STORE) || ''); } catch (_) { return ''; }
}
function rememberPromo(code) {
  const v = normPromoInput(code);
  try {
    if (v) sessionStorage.setItem(PROMO_STORE, v);
    else sessionStorage.removeItem(PROMO_STORE);
  } catch (_) { /* private mode */ }
}
function promoFromSearch(search) {
  try { return normPromoInput(new URLSearchParams(search).get('promo') || ''); } catch (_) { return ''; }
}
function currentPromoValue() {
  const shop = $('shop-promo-input');
  const auth = $('auth-promo-input');
  return normPromoInput((shop && shop.value) || (auth && auth.value) || rememberedPromo());
}
function fillPromoInputs() {
  const code = rememberedPromo();
  if (!code) return;
  if ($('auth-promo-input') && !$('auth-promo-input').value) $('auth-promo-input').value = code;
  if ($('shop-promo-input') && !$('shop-promo-input').value) $('shop-promo-input').value = code;
}
function promoErrorKey(res) {
  const err = res && (res.error || res.code);
  if (err === 'already-redeemed') return 'promoAlready';
  if (err === 'disabled') return 'promoDisabled';
  if (err === 'not-signed-in') return 'promoNeedSignIn';
  if (err === 'invalid' || err === 'invalid-code') return 'promoInvalid';
  if (err === 'code-used') return 'shopCodeUsed';
  if (err === 'already-full-access') return 'shopCodeAlready';
  if (err === 'too-many-tries') return 'shopCodeTooMany';
  return 'shopError';
}
function promoSuccessText(res) {
  if (res && (res.kind === 'access-code' || res.fullAccess === true) && res.kind !== 'promo') {
    const msg = res.message && (res.message[lang] || res.message.en);
    return msg || t('shopCodeOk');
  }
  const n = Number(res && (res.granted || res.coins)) || 0;
  return t('promoAdded').replace('{n}', n.toLocaleString());
}
function renderShopPromo() {
  const box = $('shop-promo');
  if (!box) return;
  const signed = !!(state.account && state.coins && state.coins.enabled && state.coins.signedIn);
  box.classList.toggle('hidden', !signed);
  fillPromoInputs();
}
async function applyPromoCode(code, msgEl) {
  const value = normPromoInput(code);
  if (!value) return null;
  rememberPromo(value);
  const res = await postJson('/api/promo/redeem', { code: value }).then((r) => r.json()).catch(() => null);
  if (res && res.ok) {
    rememberPromo('');
    if ($('auth-promo-input')) $('auth-promo-input').value = '';
    if ($('shop-promo-input')) $('shop-promo-input').value = '';
    await refreshAccount();
    await refreshCoins();
    renderCoins();
    if (shopIsOpen()) renderShop();
    if (msgEl) msgEl.textContent = promoSuccessText(res);
    return res;
  }
  if (msgEl) msgEl.textContent = t(promoErrorKey(res));
  return res;
}
function capturePromoFromUrl() {
  const fromUrl = promoFromSearch(location.search);
  if (fromUrl) rememberPromo(fromUrl);
  fillPromoInputs();
  if (fromUrl) {
    try {
      const u = new URL(location.href);
      u.searchParams.delete('promo');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (_) { /* ignore */ }
  }
}
// `want` is the tab to show: 'back' from the back button, or nothing for the
// default (Decks). "Get more coins" opens the shop with the packs at the top.
function setShopOpen(open, want) {
  const panel = $('shop-panel');
  if (!panel) return;
  panel.classList.toggle('hidden', !open);
  document.body.classList.toggle('shop-open', !!open);
  document.documentElement.classList.toggle('shop-open', !!open);
  if (open) {
    shopMsg('');
    if ($('shop-promo-msg')) $('shop-promo-msg').textContent = '';
    state.shopTab = shopDefaultTab(want || null, shopTabsAvailable(state.coins));
    renderShop();
    renderShopPromo();
    refreshCoins();
    const close = $('btn-shop-back');
    if (close) close.focus();
  }
}
// Every "Open shop" / "Shop" / "Get more coins" button opens the same dialog.
document.querySelectorAll('[data-open-shop]').forEach((b) => {
  b.addEventListener('click', () => setShopOpen(true, null));
});
if ($('btn-shop-back')) $('btn-shop-back').addEventListener('click', () => setShopOpen(false));
if ($('shop-panel')) $('shop-panel').addEventListener('click', (e) => { if (e.target === $('shop-panel')) setShopOpen(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && accountIsOpen()) { setAccountOpen(false); return; }
  if (e.key === 'Escape' && shopIsOpen()) setShopOpen(false);
});
if ($('shop-account-link')) $('shop-account-link').addEventListener('click', (e) => { e.preventDefault(); setAccountOpen(true); });
if ($('btn-account-back')) $('btn-account-back').addEventListener('click', () => setAccountOpen(false));
if ($('account-panel')) $('account-panel').addEventListener('click', (e) => { if (e.target === $('account-panel')) setAccountOpen(false); });
if ($('btn-account-signin')) $('btn-account-signin').addEventListener('click', () => { setAccountOpen(false); setShopOpen(false); openAuth('auth-email'); });
if ($('shop-coin-flip')) {
  const coin = $('shop-coin-flip');
  const flip = () => { coin.classList.remove('flipped'); void coin.offsetWidth; coin.classList.add('flipped'); };
  coin.addEventListener('click', flip);
  coin.addEventListener('focus', flip);
}
if ($('btn-lobby-coin-flip')) {
  const coin = $('btn-lobby-coin-flip');
  const flip = () => { coin.classList.remove('flipped'); void coin.offsetWidth; coin.classList.add('flipped'); };
  coin.addEventListener('click', flip);
  coin.addEventListener('focus', flip);
}
refreshCoins();
async function authSend() {
  const email = $('auth-email-input').value.trim();
  if (!email) { $('auth-email-input').focus(); return; }
  $('btn-auth-send').disabled = true;
  const res = await postJson('/api/auth/request', { email, locale: lang }).then((r) => r.json()).catch(() => null);
  $('btn-auth-send').disabled = false;
  if (!res || !res.ok) { $('auth-msg').textContent = authErrorText(res); return; }
  authState.email = email;
  $('auth-code-email').textContent = res.maskedEmail || email;
  $('auth-code-input').value = '';
  authStep('auth-code');
}
function authOpenPin() {
  const email = $('auth-email-input').value.trim();
  if (!email) { $('auth-email-input').focus(); return; }
  authState.email = email;
  if ($('auth-pin-input')) $('auth-pin-input').value = '';
  authStep('auth-pin');
}
async function authPinSignIn() {
  const pin = digitsOnly($('auth-pin-input'), 4);
  if (pin.length !== 4) { $('auth-msg').textContent = t('pinInvalid'); $('auth-pin-input').focus(); return; }
  $('btn-auth-pin-verify').disabled = true;
  const res = await postJson('/api/auth/pin-signin', { email: authState.email, pin }).then((r) => r.json()).catch(() => null);
  $('btn-auth-pin-verify').disabled = false;
  if (!res || !res.ok) { $('auth-msg').textContent = authErrorText(res); return; }
  await refreshAccount();
  await applyPendingPromoAfterSignIn();
}
function authOpenRecover() {
  if ($('auth-recover-old-email')) $('auth-recover-old-email').value = ($('auth-email-input') && $('auth-email-input').value.trim()) || '';
  if ($('auth-recover-pin')) $('auth-recover-pin').value = '';
  if ($('auth-recover-new-email')) $('auth-recover-new-email').value = '';
  authStep('auth-recover');
}
async function authRecoverSend() {
  const oldEmail = $('auth-recover-old-email').value.trim();
  const pin = digitsOnly($('auth-recover-pin'), 4);
  const newEmail = $('auth-recover-new-email').value.trim();
  if (!oldEmail || !newEmail) { $('auth-msg').textContent = t('authBadEmail'); return; }
  if (pin.length !== 4) { $('auth-msg').textContent = t('pinInvalid'); return; }
  $('btn-auth-recover-send').disabled = true;
  const res = await postJson('/api/auth/recover', { oldEmail, pin, newEmail, locale: lang }).then((r) => r.json()).catch(() => null);
  $('btn-auth-recover-send').disabled = false;
  if (!res || !res.ok) { $('auth-msg').textContent = authErrorText(res); return; }
  authState.recoverNewEmail = newEmail;
  if ($('auth-recover-code-email')) $('auth-recover-code-email').textContent = newEmail;
  if ($('auth-recover-code-input')) $('auth-recover-code-input').value = '';
  authStep('auth-recover-code');
}
async function authRecoverVerify() {
  const code = digitsOnly($('auth-recover-code-input'), 6);
  if (code.length !== 6) { $('auth-recover-code-input').focus(); return; }
  $('btn-auth-recover-verify').disabled = true;
  const res = await postJson('/api/auth/recover/verify', { newEmail: authState.recoverNewEmail, code, locale: lang }).then((r) => r.json()).catch(() => null);
  $('btn-auth-recover-verify').disabled = false;
  if (!res || !res.ok) { $('auth-msg').textContent = authErrorText(res); return; }
  await finishSignedInAuth();
}
async function authResend() {
  const res = await postJson('/api/auth/request', { email: authState.email, locale: lang }).then((r) => r.json()).catch(() => null);
  $('auth-msg').textContent = res && res.ok ? t('codeExpires') : authErrorText(res);
}
async function authVerify() {
  const code = $('auth-code-input').value.replace(/\D/g, '');
  if (code.length !== 6) { $('auth-code-input').focus(); return; }
  $('btn-auth-verify').disabled = true;
  const res = await postJson('/api/auth/verify', { email: authState.email, code }).then((r) => r.json()).catch(() => null);
  $('btn-auth-verify').disabled = false;
  if (!res || !res.ok) { $('auth-msg').textContent = authErrorText(res); return; }
  if (res.needsName) { $('auth-name-input').value = authState.pendingSignupName || ''; authState.pendingSignupName = ''; authStep('auth-name'); return; }
  // R59: an existing account must see "You will appear as: <locked name>" and
  // press Continue before it can reach the lobby or a table.
  await refreshAccount();
  await applyPendingPromoAfterSignIn();
}

let pendingPromoNotice = '';
async function applyPendingPromoAfterSignIn() {
  const pending = currentPromoValue();
  const promoRes = pending ? await applyPromoCode(pending, null) : null;
  pendingPromoNotice = promoRes ? (promoRes.ok ? promoSuccessText(promoRes) : t(promoErrorKey(promoRes))) : '';
  await finishSignedInAuth();
}

async function goStraightToLobbyAfterAuth() {
  $('auth-box').classList.add('hidden');
  await refreshAccount();
  if (pendingPromoNotice && $('lobby-msg')) $('lobby-msg').textContent = pendingPromoNotice;
  pendingPromoNotice = '';
  if (state.account) {
    await enterLobby();
    if (!state.lobbyToken && $('lobby-main').classList.contains('hidden')) {
      $('lobby-enter').classList.remove('hidden');
    }
  } else {
    $('lobby-enter').classList.remove('hidden');
  }
}

async function finishSignedInAuth() {
  signedInNameConfirmed = true;
  if ($('btn-auth-back')) $('btn-auth-back').classList.remove('hidden');
  await goStraightToLobbyAfterAuth();
}

function showExistingAppear() {
  $('lobby-enter').classList.add('hidden');
  $('auth-box').classList.remove('hidden');
  $('btn-auth-back').classList.add('hidden');
  authStep('auth-appear-step');
  signedInNameConfirmed = false;
  updateAuthAppear();
}
function updateAuthAppear() {
  const a = state.account;
  if ($('auth-appear-existing') && a) $('auth-appear-existing').textContent = appearText(a.name);
  if ($('auth-appear') && authState.name) $('auth-appear').textContent = appearText(authState.name);
}
async function authAppearContinue() {
  signedInNameConfirmed = true;
  $('btn-auth-back').classList.remove('hidden');
  updateNamePreview();
  await goStraightToLobbyAfterAuth();
}
async function authCheckName() {
  const name = $('auth-name-input').value.trim();
  const dob = checkDobClient($('auth-dob-input') && $('auth-dob-input').value);
  if (dob.error) { $('auth-msg').textContent = authErrorText(dob); return; }
  const H = handlesApi();
  if (H) {
    const checked = H.checkHandle(name);
    if (checked.error) { $('auth-msg').textContent = authErrorText(checked); return; }
  }
  const country = $('auth-country-input') ? $('auth-country-input').value : '';
  const res = await postJson('/api/auth/name-check', { name }).then((r) => r.json()).catch(() => null);
  if (!res || !res.ok) { $('auth-msg').textContent = authErrorText(res); return; }
  authState.name = res.name;
  authState.dateOfBirth = dob.dateOfBirth;
  authState.handle = res.handle || (H ? H.normalizeHandle(res.name) : '');
  authState.country = country;
  $('auth-confirm-name').textContent = res.name;
  $('auth-appear').textContent = appearText(res.name);
  authStep('auth-confirm');
}
function reportAdsConversion(sendTo, params) {
  try {
    if (typeof window.gtag !== 'function') return false;
    window.gtag('event', 'conversion', Object.assign({ send_to: sendTo }, params || {}));
    return true;
  } catch (_) {
    return false;
  }
}
async function claimAccountName(promo) {
  return postJson('/api/auth/name', { name: authState.name, confirm: true, promo: promo || undefined, dateOfBirth: authState.dateOfBirth, country: authState.country || undefined }).then((r) => r.json()).catch(() => null);
}
async function authConfirmName() {
  $('btn-auth-confirm').disabled = true;
  const promo = currentPromoValue();
  if (promo) rememberPromo(promo);
  const res = await claimAccountName(promo, { dateOfBirth: authState.dateOfBirth });
  $('btn-auth-confirm').disabled = false;
  if (!res || !res.ok) {
    authStep('auth-name');
    $('auth-msg').textContent = authErrorText(res);
    return;
  }
  reportAdsConversion('AW-18651385490/ABpvCJKK-dMdEJKd1r1F');
  signedInNameConfirmed = true; // the new name was just confirmed on the appear step
  if (res.promo && res.promo.ok) {
    rememberPromo('');
    if ($('auth-promo-input')) $('auth-promo-input').value = '';
    pendingPromoNotice = promoSuccessText(res.promo);
  } else if (res.promo && !res.promo.ok) {
    pendingPromoNotice = t(promoErrorKey(res.promo));
  }
  await goStraightToLobbyAfterAuth();
}
async function landingSignUp() {
  const raw = String(($('lobby-name') && $('lobby-name').value) || '').trim();
  authState.pendingSignupName = '';
  $('lobby-msg').textContent = '';
  if (!raw) {
    if ($('auth-signup-email')) $('auth-signup-email').value = '';
    openAuth('auth-signup', 'signup');
    return;
  }
  const btn = $('btn-signin');
  if (btn) btn.disabled = true;
  const res = await postJson('/api/auth/signup-check', { input: raw }).then((r) => r.json()).catch(() => null);
  if (btn) btn.disabled = false;
  if (!res || !res.ok) {
    $('lobby-msg').textContent = authErrorText(res);
    return;
  }
  if (res.kind === 'email') {
    if ($('auth-signup-email')) $('auth-signup-email').value = res.email;
  } else {
    if ($('auth-signup-email')) $('auth-signup-email').value = '';
    if (res.kind === 'handle' && res.name) authState.pendingSignupName = res.name;
  }
  openAuth('auth-signup', 'signup');
}
async function authSignupSubmit() {
  const name = String(authState.pendingSignupName || ($('auth-signup-name') && $('auth-signup-name').value) || '').trim();
  const email = String(($('auth-signup-email') && $('auth-signup-email').value) || '').trim();
  const yearStr = digitsOnly($('auth-signup-year'), 4);
  const country = $('auth-signup-country') ? $('auth-signup-country').value : '';
  $('auth-msg').textContent = '';
  if (!name) {
    if ($('auth-signup-name-wrap')) $('auth-signup-name-wrap').classList.remove('hidden');
    $('auth-msg').textContent = authErrorText({ error: 'name-invalid' });
    if ($('auth-signup-name')) $('auth-signup-name').focus();
    return;
  }
  const H = handlesApi();
  if (H) {
    const checked = H.checkHandle(name);
    if (checked.error) {
      if ($('auth-signup-name-wrap')) $('auth-signup-name-wrap').classList.remove('hidden');
      $('auth-msg').textContent = authErrorText(checked);
      if ($('auth-signup-name')) $('auth-signup-name').focus();
      return;
    }
  }
  if (!email || !email.includes('@')) {
    $('auth-msg').textContent = authErrorText({ error: 'bad-email' });
    if ($('auth-signup-email')) $('auth-signup-email').focus();
    return;
  }
  if (yearStr.length !== 4) {
    $('auth-msg').textContent = t('yearInvalid');
    if ($('auth-signup-year')) $('auth-signup-year').focus();
    return;
  }
  const dobCheck = checkDobClient(yearStr + '-01-01');
  if (dobCheck.error) {
    $('auth-msg').textContent = authErrorText(dobCheck);
    if ($('auth-signup-year')) $('auth-signup-year').focus();
    return;
  }
  const btn = $('btn-auth-signup-submit');
  if (btn) btn.disabled = true;
  const emailCheck = await postJson('/api/auth/signup-check', { input: email }).then((r) => r.json()).catch(() => null);
  if (!emailCheck || !emailCheck.ok) {
    if (btn) btn.disabled = false;
    $('auth-msg').textContent = authErrorText(emailCheck);
    if ($('auth-signup-email')) $('auth-signup-email').focus();
    return;
  }
  const nameCheck = await postJson('/api/auth/name-check', { name }).then((r) => r.json()).catch(() => null);
  if (!nameCheck || !nameCheck.ok) {
    if (btn) btn.disabled = false;
    authState.pendingSignupName = '';
    if ($('auth-signup-name-wrap')) $('auth-signup-name-wrap').classList.remove('hidden');
    $('auth-msg').textContent = authErrorText(nameCheck);
    if ($('auth-signup-name')) $('auth-signup-name').focus();
    return;
  }
  const reqRes = await postJson('/api/auth/request', { email, locale: lang }).then((r) => r.json()).catch(() => null);
  if (btn) btn.disabled = false;
  if (!reqRes || !reqRes.ok) {
    $('auth-msg').textContent = authErrorText(reqRes);
    return;
  }
  authState.email = email;
  authState.name = nameCheck.name;
  authState.dateOfBirth = dobCheck.dateOfBirth;
  authState.country = country;
  if ($('auth-signup-code-email')) $('auth-signup-code-email').textContent = reqRes.maskedEmail || email;
  if ($('auth-signup-code-input')) $('auth-signup-code-input').value = '';
  authStep('auth-signup-code');
}
async function authSignupVerify() {
  const code = digitsOnly($('auth-signup-code-input'), 6);
  if (code.length !== 6) { if ($('auth-signup-code-input')) $('auth-signup-code-input').focus(); return; }
  const btn = $('btn-auth-signup-enter');
  if (btn) btn.disabled = true;
  const vRes = await postJson('/api/auth/verify', { email: authState.email, code }).then((r) => r.json()).catch(() => null);
  if (!vRes || !vRes.ok) {
    if (btn) btn.disabled = false;
    $('auth-msg').textContent = authErrorText(vRes);
    return;
  }
  if (vRes.needsName) {
    const promo = currentPromoValue();
    if (promo) rememberPromo(promo);
    const nRes = await claimAccountName(promo);
    if (btn) btn.disabled = false;
    if (!nRes || !nRes.ok) {
      authState.pendingSignupName = '';
      if ($('auth-signup-name-wrap')) $('auth-signup-name-wrap').classList.remove('hidden');
      authStep('auth-signup');
      $('auth-msg').textContent = authErrorText(nRes);
      return;
    }
    reportAdsConversion('AW-18651385490/ABpvCJKK-dMdEJKd1r1F');
    if (nRes.promo && nRes.promo.ok) {
      rememberPromo('');
      if ($('auth-promo-input')) $('auth-promo-input').value = '';
    }
  } else if (btn) {
    btn.disabled = false;
  }
  authState.pendingSignupName = '';
  signedInNameConfirmed = true;
  await goStraightToLobbyAfterAuth();
}
async function authSignupResend() {
  const res = await postJson('/api/auth/request', { email: authState.email, locale: lang }).then((r) => r.json()).catch(() => null);
  $('auth-msg').textContent = res && res.ok ? t('codeExpires') : authErrorText(res);
}
$('btn-signin').onclick = landingSignUp;
async function landingSignIn() {
  const raw = String(($('lobby-name') && $('lobby-name').value) || '').trim();
  if (!raw || (!raw.startsWith('@') && !raw.includes('@'))) {
    openAuth('auth-email', 'signin');
    return;
  }
  const btn = $('btn-signin-returning');
  if (btn) btn.disabled = true;
  $('lobby-msg').textContent = '';
  const res = await postJson('/api/auth/signin-start', { email: raw, locale: lang }).then((r) => r.json()).catch(() => null);
  if (btn) btn.disabled = false;
  if (!res || !res.ok) {
    $('lobby-msg').textContent = authErrorText(res);
    return;
  }
  if ($('auth-email-input')) $('auth-email-input').value = raw;
  authState.email = raw;
  if (res.method === 'pin') {
    if ($('auth-pin-input')) $('auth-pin-input').value = '';
    openAuth('auth-pin', 'signin');
    return;
  }
  if ($('auth-code-email')) $('auth-code-email').textContent = res.maskedEmail || raw;
  if ($('auth-code-input')) $('auth-code-input').value = '';
  openAuth('auth-code', 'signin');
}
if ($('btn-signin-returning')) $('btn-signin-returning').onclick = landingSignIn;
$('btn-auth-send').onclick = authSend;
if ($('btn-auth-pin')) $('btn-auth-pin').onclick = authOpenPin;
if ($('btn-auth-pin-verify')) $('btn-auth-pin-verify').onclick = authPinSignIn;
if ($('btn-auth-pin-email')) $('btn-auth-pin-email').onclick = authSend;
if ($('btn-auth-lost-email')) $('btn-auth-lost-email').onclick = authOpenRecover;
if ($('btn-auth-recover-send')) $('btn-auth-recover-send').onclick = authRecoverSend;
if ($('btn-auth-recover-verify')) $('btn-auth-recover-verify').onclick = authRecoverVerify;
$('btn-auth-resend').onclick = authResend;
$('btn-auth-verify').onclick = authVerify;
$('btn-auth-name').onclick = authCheckName;
$('btn-auth-confirm').onclick = authConfirmName;
$('btn-auth-rename').onclick = () => authStep('auth-name');
$('btn-auth-appear-continue').onclick = authAppearContinue;
if ($('btn-auth-signup-submit')) $('btn-auth-signup-submit').onclick = authSignupSubmit;
if ($('btn-auth-signup-enter')) $('btn-auth-signup-enter').onclick = authSignupVerify;
if ($('btn-auth-signup-resend')) $('btn-auth-signup-resend').onclick = authSignupResend;
if ($('auth-signup-year')) {
  $('auth-signup-year').addEventListener('input', () => digitsOnly($('auth-signup-year'), 4));
  $('auth-signup-year').addEventListener('keydown', (e) => { if (e.key === 'Enter') authSignupSubmit(); });
}
if ($('auth-signup-email')) $('auth-signup-email').addEventListener('keydown', (e) => { if (e.key === 'Enter') authSignupSubmit(); });
if ($('auth-signup-code-input')) {
  $('auth-signup-code-input').addEventListener('input', () => digitsOnly($('auth-signup-code-input'), 6));
  $('auth-signup-code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') authSignupVerify(); });
}
$('btn-auth-back').onclick = () => {
  if ($('auth-signup-code') && !$('auth-signup-code').classList.contains('hidden')) { authStep('auth-signup'); return; }
  const pinOrRecover = ['auth-pin', 'auth-recover', 'auth-recover-code', 'auth-code'].some((id) => $(id) && !$(id).classList.contains('hidden'));
  if (pinOrRecover) { authStep('auth-email'); return; }
  closeAuth();
};
refreshOAuthProviders();
if ($('auth-promo-input')) {
  $('auth-promo-input').addEventListener('input', () => rememberPromo($('auth-promo-input').value));
}
if ($('btn-shop-promo')) {
  $('btn-shop-promo').onclick = async () => {
    const btn = $('btn-shop-promo');
    btn.disabled = true;
    await applyPromoCode($('shop-promo-input') && $('shop-promo-input').value, $('shop-promo-msg'));
    btn.disabled = false;
  };
}
if ($('shop-promo-input')) {
  $('shop-promo-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('btn-shop-promo').click(); } });
  $('shop-promo-input').addEventListener('input', () => rememberPromo($('shop-promo-input').value));
}
$('auth-email-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') authSend(); });
$('auth-code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') authVerify(); });
$('auth-name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') authCheckName(); });
if ($('auth-pin-input')) {
  $('auth-pin-input').addEventListener('input', () => digitsOnly($('auth-pin-input'), 4));
  $('auth-pin-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') authPinSignIn(); });
}
if ($('auth-recover-pin')) $('auth-recover-pin').addEventListener('input', () => digitsOnly($('auth-recover-pin'), 4));
if ($('auth-recover-code-input')) {
  $('auth-recover-code-input').addEventListener('input', () => digitsOnly($('auth-recover-code-input'), 6));
  $('auth-recover-code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') authRecoverVerify(); });
}
['account-pin-current', 'account-pin-input', 'account-pin-confirm'].forEach((id) => {
  if ($(id)) $(id).addEventListener('input', () => digitsOnly($(id), 4));
});
if ($('btn-account-pin-set')) $('btn-account-pin-set').onclick = () => openAccountPinForm('set');
if ($('btn-account-pin-change')) $('btn-account-pin-change').onclick = () => openAccountPinForm('change');
if ($('btn-account-pin-remove')) $('btn-account-pin-remove').onclick = () => openAccountPinForm('remove');
if ($('btn-account-pin-cancel')) $('btn-account-pin-cancel').onclick = () => { accountPinEditing = false; accountPinMode = ''; renderAccountModal(); };
if ($('btn-account-pin-save')) {
  $('btn-account-pin-save').onclick = async () => {
    const msg = $('account-pin-msg');
    const currentPin = digitsOnly($('account-pin-current'), 4);
    if (accountPinMode === 'remove') {
      if (currentPin.length !== 4) { if (msg) msg.textContent = t('pinNeedCurrent'); return; }
      const res = await postJson('/api/auth/pin/remove', { pin: currentPin }).then((r) => r.json()).catch(() => null);
      if (!res || !res.ok) { if (msg) msg.textContent = authErrorText(res); return; }
      accountPinEditing = false; accountPinMode = '';
      if (msg) msg.textContent = t('pinRemoved');
      await refreshAccount();
      renderAccountModal();
      return;
    }
    const pin = digitsOnly($('account-pin-input'), 4);
    const confirm = digitsOnly($('account-pin-confirm'), 4);
    if (pin.length !== 4) { if (msg) msg.textContent = t('pinInvalid'); return; }
    if (pin !== confirm) { if (msg) msg.textContent = t('pinMismatch'); return; }
    if (accountPinMode === 'change' && currentPin.length !== 4) { if (msg) msg.textContent = t('pinNeedCurrent'); return; }
    const res = await postJson('/api/auth/pin', { pin, confirm, currentPin: currentPin || undefined }).then((r) => r.json()).catch(() => null);
    if (!res || !res.ok) { if (msg) msg.textContent = authErrorText(res); return; }
    accountPinEditing = false; accountPinMode = '';
    if (msg) msg.textContent = t('pinSaved');
    await refreshAccount();
    renderAccountModal();
  };
}
fillCountrySelects();
if ($('btn-account-username-save')) {
  $('btn-account-username-save').onclick = async () => {
    const msg = $('account-username-msg');
    const raw = $('account-username-input') ? $('account-username-input').value : '';
    const res = await postJson('/api/auth/handle', { handle: raw }).then((r) => r.json()).catch(() => null);
    if (!res || !res.ok) { if (msg) msg.textContent = authErrorText(res); return; }
    if (msg) msg.textContent = t('handleSaved');
    await refreshAccount();
    renderAccountModal();
  };
}
if ($('btn-account-country-save')) {
  $('btn-account-country-save').onclick = async () => {
    const btn = $('btn-account-country-save');
    if (btn && btn.dataset.mode === 'edit') {
      accountCountryEditing = true;
      renderAccountModal();
      if ($('account-country-input')) $('account-country-input').focus();
      return;
    }
    const msg = $('account-country-msg');
    const raw = $('account-country-input') ? $('account-country-input').value : '';
    const res = await postJson('/api/auth/country', { country: raw }).then((r) => r.json()).catch(() => null);
    if (!res || !res.ok) { if (msg) msg.textContent = authErrorText(res); return; }
    accountCountryEditing = false;
    if (msg) msg.textContent = t('countrySaved');
    await refreshAccount();
    renderAccountModal();
  };
}
$('btn-signout').onclick = async () => {
  await postJson('/api/auth/signout', {}).catch(() => null);
  signedInNameConfirmed = false;
  renderAccount(null);
  refreshCoins();
};

// ----------------------------------------------------------- boot
// ALWAYS start on the landing page (name + language) first, never auto-resume
// into the lobby — that confused people who expected the entry screen.
// ---------------------------------------------------- live waiting room
// Nov 29, 2026 (Dannel): a livelier waiting room. The server is the authority
// (src/lobby-room.js): seat cards, ready, join notices and reactions arrive on
// every watchRoom poll; the client only paints them, once each.
const REACTION_EMOJI = { vamos: '💪', suerte: '🍀', ole: '👏', laugh: '😂', heart: '❤️', clap: '🎉' };
const REACTION_POP_MS = 2000;
const LOBBY_TOAST_MS = 2600;
// Sample cards flipped when the host picks a deck (and on joining).
const DECK_PREVIEW_CARDS = [
  { id: 'pv1', rank: 1, suit: 'Oros' }, { id: 'pv2', rank: 7, suit: 'Copas' },
  { id: 'pv3', rank: 12, suit: 'Espadas' }, { id: 'pv4', rank: 5, suit: 'Bastos' },
];

function lobbyRoomState() {
  if (state.wrCode !== state.code) {
    state.wrCode = state.code;
    state.wrSeen = new Set();       // join notice + reaction seqs already shown
    state.wrPreviewDeck = null;     // the deck last flipped in the preview
  }
  return state;
}

function seatCardHtml(c) {
  const tags = [];
  if (c.isHost) tags.push(`<span class="sc-tag host">👑 ${escapeHtml(t('hostTag'))}</span>`);
  if (c.isYou) tags.push(`<span class="sc-tag you">${escapeHtml(t('youTag'))}</span>`);
  const level = typeof c.level === 'number'
    ? (() => { const crown = !!(c.goldenCrown || wearsGoldenCrown(c.accountId)); const medal = crown ? '' : podiumMedalOf(c.accountId, c.podiumMedal); const label = levelAriaLabel(c.level, crown, medal); return `<span class="sc-level" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${levelBadgeSvg(c.level, { crown, medal })}</span>`; })() : '';
  const xp = typeof c.xpPct === 'number'
    ? `<span class="sc-xp" title="${escapeHtml(String(c.xp))} XP"><span class="sc-xp-fill" style="width:${Math.max(0, Math.min(100, c.xpPct))}%"></span></span>` : '';
  return `<span class="sc-dot" aria-hidden="true"></span>` +
    `<span class="sc-main"><span class="sc-name">${escapeHtml(dn(c))}</span>${level}${tags.join('')}</span>` +
    xp + `<span class="sc-pop" aria-hidden="true"></span>`;
}
function renderSeatCards(res) {
  const ul = $('lobby-players');
  if (!ul) return;
  const cards = Array.isArray(res.seatCards) ? res.seatCards
    : (res.lobby || []).map((p, i) => ({ seat: i, name: p.name, guest: !!p.guest, isBot: p.isBot, ready: !!p.isBot }));
  // Rebuild only what changed, so a reaction bubble in flight is not wiped.
  const want = cards.map((c) => String(c.seat));
  [...ul.children].forEach((li) => { if (!want.includes(li.dataset.seat)) li.remove(); });
  cards.forEach((c, i) => {
    let li = ul.querySelector(`li[data-seat="${c.seat}"]`);
    const html = seatCardHtml(c);
    if (!li) {
      li = document.createElement('li');
      li.dataset.seat = String(c.seat);
      li.className = 'seat-card enter';
      setTimeout(() => li.classList.remove('enter'), 400);
    }
    if (li.dataset.html !== html) {
      const pop = li.querySelector('.sc-pop');
      li.innerHTML = html;
      if (pop && pop.classList.contains('show')) li.replaceChild(pop, li.querySelector('.sc-pop'));
      li.dataset.html = html;
    }
    li.classList.toggle('ready', !!c.ready);
    li.classList.toggle('is-you', !!c.isYou);
    if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
  });
}

function renderWaitingRoom(res) {
  renderModeBadge(res);
  lobbyRoomState();
  const humans = Number(res.humanCount) || 0;
  const amSeated = !!state.seatId && !res.spectator;
  // Ready-up
  const row = $('ready-row');
  const showReady = amSeated && humans >= 2;
  row.classList.toggle('hidden', !amSeated);
  const btn = $('btn-ready');
  btn.classList.toggle('hidden', !showReady);
  btn.classList.toggle('is-ready', !!res.youReady);
  btn.setAttribute('aria-pressed', res.youReady ? 'true' : 'false');
  btn.textContent = t(res.youReady ? 'imReady' : 'readyUp');
  $('ready-count').textContent = humans >= 2
    ? (res.allReady ? t('allReadyStarting') : t('readyCount').replace('{n}', String(res.readyCount || 0)).replace('{m}', String(humans)))
    : t('waitForPlayer');
  // Fresh join toasts (never your own) and reactions, each shown once.
  const mine = (res.seatCards || []).find((c) => c.isYou);
  const joins = (res.joinNotices || []).filter((n) => !state.wrSeen.has('j' + n.seq));
  joins.forEach((n) => state.wrSeen.add('j' + n.seq));
  const others = joins.filter((n) => !mine || n.seat !== mine.seat);
  if (others.length) {
    showLobbyToast(others.map((n) => t('playerJoined').replace('{name}', dn(n))).join(' · '));
    playSound('chime');
  }
  for (const r of (res.reactions || [])) {
    if (state.wrSeen.has('r' + r.seq)) continue;
    state.wrSeen.add('r' + r.seq);
    popReaction(r.seat, r.id);
  }
  // Deck preview on join and whenever the host changes the deck.
  const deck = res.cardDeck || 'stained-glass';
  if (state.wrPreviewDeck !== deck) { state.wrPreviewDeck = deck; flipDeckPreview(); }
  renderRoomSoundToggle();
  showTipCard();
}

function showLobbyToast(text) {
  const el = $('lobby-toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(state.lobbyToastTimer);
  state.lobbyToastTimer = setTimeout(() => el.classList.remove('show'), LOBBY_TOAST_MS);
}

function popReaction(seat, id) {
  const li = document.querySelector(`#lobby-players li[data-seat="${seat}"]`);
  const pop = li && li.querySelector('.sc-pop');
  if (!pop || !REACTION_EMOJI[id]) return;
  const label = { vamos: t('reactVamos'), suerte: t('reactSuerte'), ole: t('reactOle') }[id];
  pop.textContent = REACTION_EMOJI[id] + (label ? ' ' + label : '');
  pop.classList.remove('show');
  void pop.offsetWidth; // restart the pop animation
  pop.classList.add('show');
  clearTimeout(pop._t);
  pop._t = setTimeout(() => pop.classList.remove('show'), REACTION_POP_MS);
}

function flipDeckPreview() {
  const box = $('deck-preview');
  if (!box) return;
  box.innerHTML = DECK_PREVIEW_CARDS.map((c, i) =>
    `<div class="dp-card" style="--i:${i}"><div class="dp-inner">` +
    `<div class="dp-back"></div><div class="dp-front card ${faceClass(c)}">${cardFaceHtml(c, { mark: true })}</div>` +
    '</div></div>').join('');
  box.classList.remove('flip');
  void box.offsetWidth;
  box.classList.add('flip');
}

$('btn-ready').onclick = async () => {
  const btn = $('btn-ready');
  const next = !btn.classList.contains('is-ready');
  btn.disabled = true;
  const r = await postJson('/api/room/ready', { code: state.code, seat: state.seatId, ready: next })
    .then((x) => x.json()).catch(() => null);
  btn.disabled = false;
  if (r && r.ok) {
    btn.classList.toggle('is-ready', r.ready);
    btn.textContent = t(r.ready ? 'imReady' : 'readyUp');
    playSound('tap');
  }
  watchRoom().catch(() => null);
};

// Waiting-room mute: the same setting as the table's 🔊 button (sound.js).
function renderRoomSoundToggle() {
  const b = $('btn-room-sound');
  if (!b || !window.ChinchonSound) { if (b) b.classList.add('hidden'); return; }
  const muted = window.ChinchonSound.isMuted();
  b.textContent = muted ? '🔇' : '🔊';
  b.setAttribute('aria-pressed', muted ? 'true' : 'false');
  b.setAttribute('aria-label', t(muted ? 'roomSoundOff' : 'roomSoundOn'));
  b.title = t(muted ? 'roomSoundOff' : 'roomSoundOn');
}
$('btn-room-sound').onclick = () => {
  if (!window.ChinchonSound) return;
  window.ChinchonSound.setMuted(!window.ChinchonSound.isMuted());
  if (window.ChinchonSound.isMuted()) snapShuffledReveal();
  renderRoomSoundToggle();
  if (typeof renderSoundToggle === 'function') renderSoundToggle();
  playSound('chime');
};

// Tip of the day: picked by the local date, tap for the next one. The list
// lives in public/lobby-tips.json. Hidden until Dannel approves (`approved: true`).
window.__tipIndexFor = (date, n) => (n > 0 ? (((Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 86400000)) % n) + n) % n : 0);
function loadTips() {
  if (state.tipsLoad) return state.tipsLoad;
  state.tipsLoad = fetch('/lobby-tips.json').then((r) => r.json()).then((j) => {
    const raw = (j && j.approved === true && Array.isArray(j.tips)) ? j.tips : [];
    state.tips = raw.filter((x) => x && x.en && x.es);
    state.tipIdx = window.__tipIndexFor(new Date(), state.tips.length);
  }).catch(() => { state.tips = []; });
  return state.tipsLoad;
}
function paintTip() {
  const card = $('tip-card');
  const tips = state.tips || [];
  card.classList.toggle('hidden', !tips.length);
  if (!tips.length) return;
  const tip = tips[(state.tipIdx || 0) % tips.length];
  $('tip-kind').textContent = t(tip.kind === 'life' ? 'tipLife' : 'tipGame');
  $('tip-text').textContent = lang === 'es' ? tip.es : tip.en;
  card.classList.toggle('life', tip.kind === 'life');
}
function showTipCard() {
  if (state.tips) { paintTip(); return; }
  loadTips().then(paintTip);
}
$('tip-card').onclick = () => {
  if (!state.tips || !state.tips.length) return;
  state.tipIdx = ((state.tipIdx || 0) + 1) % state.tips.length;
  const card = $('tip-card');
  card.classList.remove('turn'); void card.offsetWidth; card.classList.add('turn');
  paintTip();
};

function paintLandingPreview() {
  const box = document.getElementById('landing-cards');
  const wrap = document.getElementById('landing-preview');
  if (!box || typeof suitEmblem !== 'function') return;
  if (wrap) wrap.setAttribute('aria-label', t('landingPreviewLabel'));
  if (state.account) {
    box.innerHTML = `<span class="landing-card card oros has-wild">${marcaFaceHtml()}</span>`;
    return;
  }
  const cards = [
    { rank: 7, suit: 'Bastos', src: '/decks/stained-glass/07-bastos.webp' },
    { rank: 10, suit: 'Espadas', src: '/decks/stained-glass/10-espadas.webp' },
    { rank: 11, suit: 'Copas', src: '/decks/stained-glass/11-copas.webp' },
    { rank: 12, suit: 'Oros', src: '/decks/stained-glass/12-oros.webp' },
  ];
  box.innerHTML = cards.map((c) => (
    `<span class="landing-card card is-art ${c.suit.toLowerCase()}"><img class="landing-card-art" src="${c.src}" alt="" /></span>`
  )).join('');
}

(function boot() {
  show($('globby'));
  $('lobby-enter').classList.remove('hidden');
  $('lobby-main').classList.add('hidden');
  $('lobby-name').value = '';
  paintLandingPreview();
  capturePromoFromUrl();
  refreshAccount().then((me) => {
    if (me && me.signedIn && !me.needsName && !state.code && $('auth-box').classList.contains('hidden') && !$('lobby-enter').classList.contains('hidden')) {
      enterLobby();
    }
  }).catch(() => null);
  // Room link: read ?room=CODE once and drop it from the address bar, so a
  // refresh does not join again.
  const linkRoom = window.__roomFromSearch(location.search);
  if (new URLSearchParams(location.search).has('room')) {
    try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
  }
  let playing = null;
  try { playing = JSON.parse(sessionStorage.getItem('chinchon-playing') || 'null'); } catch { playing = null; }
  // Refresh mid-hand: this tab still has the room. A new tab does not.
  if (playing && playing.code && playing.seatId) {
    state.code = playing.code;
    state.seatId = playing.seatId;
    state.lobbyToken = playing.lobbyToken || null;
    state.lobbyName = playing.lobbyName || null;
    enterGame();
    return;
  }
  // Crash rejoin (Nov 29): back into a saved seat; links use joinByCode.
  if (!linkRoom && savedSeats().length) autoReclaim().catch(() => false);
  if (linkRoom) {
    const saved = loadLobby();
    if (saved && saved.name && savedNameOk(saved.name)) {
      // Already has a name on this device: straight into the room.
      state.lobbyToken = saved.token || null;
      state.lobbyName = saved.name;
      joinByCode(linkRoom);
      return;
    }
    // No name yet: the landing name entry first; enterLobby() joins after.
    state.linkRoom = linkRoom;
  }
  $('lobby-name').focus();
})();

// Landing page: "Join lobby" saves the name and opens the lobby, where the
// player picks Play solo / Multiplayer room / Join room. Signed-out visitors
// can also tap Play Now as a Guest to choose a guided or regular hand.
$('btn-go-lobby').onclick = landingGo;
if ($('btn-play-guest')) $('btn-play-guest').onclick = tapPlayAsGuest;
if ($('btn-guest-guided')) $('btn-guest-guided').onclick = tapGuestGuided;
if ($('btn-guest-regular')) $('btn-guest-regular').onclick = tapGuestRegular;
if ($('btn-guest-choice-back')) $('btn-guest-choice-back').onclick = hideGuestChoice;
renderGuestPlayButton();

// Light the saved language's buttons, then translate the page.
document.querySelectorAll('.lang-btn').forEach((x) => x.classList.toggle('active', x.dataset.lang === lang));
applyLang();
refreshOAuthProviders();
(function handleOAuthReturn() {
  const qs = new URLSearchParams(location.search);
  const authFlag = qs.get('auth');
  const authErr = qs.get('auth_error');
  if (!authFlag && !authErr) return;
  qs.delete('auth');
  qs.delete('auth_error');
  const nextUrl = location.pathname + (qs.toString() ? `?${qs.toString()}` : '') + location.hash;
  if (history && history.replaceState) history.replaceState(null, '', nextUrl);
  if (authErr) {
    openAuth('auth-email', 'signin');
    const key = authErr === 'cancelled' ? 'oauthCancelled'
      : authErr === 'no_email' ? 'oauthNoEmail'
      : authErr === 'suspended' ? 'oauthSuspended'
      : 'oauthFailed';
    if ($('auth-msg')) $('auth-msg').textContent = t(key);
  }
})();

let potmState = null;
function potmWatchingLabel(n) {
  return t('potmWatching').replace('{n}', String(Math.max(0, Number(n) || 0)));
}
function paintWatching(el, n, show) {
  if (!el) return;
  el.classList.toggle('hidden', !show);
  if (show) el.textContent = potmWatchingLabel(n);
}
function potmAvatarHtml(row) {
  const name = (row && row.name) || '?';
  const initial = escapeHtml(String(name).trim().charAt(0).toUpperCase() || '?');
  if (row && row.photoUrl) return `<img class="potm-avatar" src="${escapeHtml(row.photoUrl)}" alt="">`;
  return `<span class="potm-avatar" aria-hidden="true">${initial}</span>`;
}
function potmCountLabel(n, oneKey, manyKey) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  return `${count} ${t(count === 1 ? oneKey : manyKey)}`;
}
function potmGamesLabel(row) {
  return `${potmCountLabel(row && row.wins, 'potmWinOne', 'potmWinMany')} · ${potmCountLabel(row && row.games, 'potmGameOne', 'potmGameMany')}`;
}
function potmPlaceMark(place) {
  const n = Math.max(1, Math.min(3, Math.floor(Number(place) || 0)));
  if (!n) return '';
  const label = t(n === 1 ? 'potmPlace1' : n === 2 ? 'potmPlace2' : 'potmPlace3');
  const crown = n === 1 ? '<span class="potm-place-crown" aria-hidden="true"></span>' : '';
  return `<span class="potm-place potm-place-${n}" title="${escapeHtml(label)}">${crown}${escapeHtml(label)}</span>`;
}
function potmRowHtml(row, extra) {
  if (!row) return '';
  const games = potmGamesLabel(row);
  const crown = wearsGoldenCrown(row.accountId);
  const medal = crown ? '' : podiumMedalOf(row.accountId, row.podiumMedal);
  const badge = `<span class="potm-badge" title="${escapeHtml(levelAriaLabel(row.level || 0, crown, medal))}" aria-label="${escapeHtml(levelAriaLabel(row.level || 0, crown, medal))}">${levelBadgeSvg(row.level || 0, { crown, medal })}</span>`;
  const place = row.place ? potmPlaceMark(row.place) : '';
  return `<span class="potm-row">${place}${potmAvatarHtml(row)}<span>${escapeHtml(row.name || '')}</span>${badge}<span class="dim">${escapeHtml(games)}</span><span class="potm-xp">${escapeHtml(t('potmXp').replace('{n}', String(row.xp || 0)))}</span>${extra || ''}</span>`;
}
function potmPlaceRows(rows) {
  return (rows || []).slice(0, 3).map((row, i) => ({ ...row, place: i + 1 }));
}
function potmMonthName(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
  if (!m) return '';
  const name = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleString(lang === 'es' ? 'es' : 'en', { month: 'long', timeZone: 'UTC' });
  return lang === 'es' ? name : name;
}
function potmPrizeLine(amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  const formatted = n.toLocaleString(lang === 'es' ? 'es-ES' : 'en-US');
  return t('potmPrizeLine').replace('{n}', formatted);
}
function potmLocalTime(ms) {
  // Each viewer sees the Tiebreak clock in their own browser time zone.
  return new Date(ms).toLocaleString(lang === 'es' ? 'es' : 'en', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}
function potmPtTime(ms) {
  const stamp = new Date(ms).toLocaleString(lang === 'es' ? 'es' : 'en', {
    weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles',
  });
  return `${stamp} PT`;
}
function potmTimeLabel(ms) {
  return `${potmLocalTime(ms)} · ${potmPtTime(ms)}`;
}
function potmTimeHtml(ms) {
  return `<span class="potm-time-local">${escapeHtml(potmLocalTime(ms))}</span><span class="potm-time-pt">${escapeHtml(potmPtTime(ms))}</span>`;
}
function potmCountdown(ms) {
  const base = (potmState && Number(potmState.now)) || Date.now();
  const left = Math.max(0, ms - base);
  const h = Math.floor(left / 3600000);
  const min = Math.floor((left % 3600000) / 60000);
  return h ? `${h}h ${min}m` : `${min}m`;
}
function potmSlotPickerHtml(tb, me) {
  if (!tb || !Array.isArray(tb.slots) || !tb.slots.length) return '';
  const mine = (me && tb.picks && tb.picks[me]) || [];
  const canPick = !!(me && (tb.players || []).some((p) => p.accountId === me) && !tb.agreedAt && (!tb.deadlineAt || (potmState && potmState.now) < tb.deadlineAt));
  const buttons = tb.slots.map((slot) => {
    const on = mine.includes(slot);
    return `<button type="button" class="potm-slot${on ? ' on' : ''}" data-potm-slot="${slot}" ${canPick ? '' : 'disabled'}>${potmTimeHtml(slot)}</button>`;
  }).join('');
  const agreed = tb.agreedAt
    ? `<p class="potm-agreed">${escapeHtml(t('potmAgreed').replace('{time}', potmTimeLabel(tb.agreedAt)))} · ${escapeHtml(t('potmCountdown').replace('{time}', potmCountdown(tb.agreedAt)))}</p>`
    : `<p class="dim">${escapeHtml(t('potmPickSlots'))}</p>` + (tb.deadlineAt ? `<p class="potm-deadline">${escapeHtml(t('potmDeadline').replace('{time}', potmTimeLabel(tb.deadlineAt)))}</p>` : '');
  return `<div class="potm-slots">${buttons}</div>${agreed}`;
}
async function loadPlayerOfMonth() {
  const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } })();
  if (zone) postJson('/api/player-of-month/timezone', { timeZone: zone }).catch(() => null);
  const res = await fetch('/api/player-of-month').then((r) => r.json()).catch(() => null);
  if (res) {
    potmState = res;
    notePodium(res);
  }
  return potmState;
}
async function renderPlayerOfMonth() {
  const board = await loadPlayerOfMonth();
  const lead = $('lobby-potm-lead');
  const tb = $('lobby-potm-tiebreak');
  if (!lead) return;
  const top = potmPlaceRows(board && board.leaders);
  lead.innerHTML = top.map((row) => potmRowHtml(row)).join('');
  const lobbyPrize = $('lobby-potm-prize');
  if (lobbyPrize) lobbyPrize.textContent = potmPrizeLine(board && board.crownPrizeXp);
  const lobbyLaunch = $('lobby-potm-launch');
  if (lobbyLaunch) {
    lobbyLaunch.textContent = t('potmLaunch');
    lobbyLaunch.classList.toggle('hidden', !(board && board.launchNote));
  }
  if (tb) {
    const pending = board && board.tiebreak && board.tiebreak.status === 'pending';
    tb.classList.toggle('hidden', !pending);
    if (pending) {
      $('lobby-potm-tiebreak-title').textContent = t('potmTiebreakPending');
      $('lobby-potm-tiebreak-players').textContent = (board.tiebreak.players || []).map((p) => p.name).join(' · ');
      paintWatching($('lobby-potm-watching'), board.tiebreak.watchingCount, !!board.tiebreak.agreedAt);
      const me = board.you && board.you.accountId;
      if ($('lobby-potm-slots')) $('lobby-potm-slots').innerHTML = potmSlotPickerHtml(board.tiebreak, me);
      const canSit = !!(me && board.tiebreak.agreedAt && (board.tiebreak.players || []).some((p) => p.accountId === me));
      $('btn-potm-sit').classList.toggle('hidden', !canSit);
      $('btn-potm-sit').disabled = !canSit;
      const banner = $('lobby-potm-banner');
      if (banner) {
        const tied = !!(me && (board.tiebreak.players || []).some((p) => p.accountId === me));
        banner.classList.toggle('hidden', !(tied && board.tiebreak.agreedAt));
        if (tied && board.tiebreak.agreedAt) banner.textContent = t('potmBanner').replace('{time}', potmTimeLabel(board.tiebreak.agreedAt));
      }
    }
  }
  if ($('potm-panel') && !$('potm-panel').classList.contains('hidden')) paintPotmPanel(board);
}
function paintPotmPanel(board) {
  if (!board) return;
  const titleText = $('potm-title') && $('potm-title').querySelector('[data-i18n="potmCrownTitle"]');
  if (titleText) titleText.textContent = t('potmCrownTitle');
  if ($('potm-subtitle')) $('potm-subtitle').textContent = t('potmTitle');
  if ($('potm-prize-line')) $('potm-prize-line').textContent = potmPrizeLine(board.crownPrizeXp);
  const launch = $('potm-launch');
  if (launch) {
    launch.textContent = t('potmLaunch');
    launch.classList.toggle('hidden', !board.launchNote);
  }
  const crowned = $('potm-crowned');
  if (board.crowned) {
    crowned.classList.remove('hidden');
    const second = board.crowned.runnerUp
      ? `<div class="potm-second">${potmRowHtml({ ...board.crowned.runnerUp, place: 2 })}</div>`
      : '';
    const third = board.crowned.third
      ? `<div class="potm-third">${potmRowHtml({ ...board.crowned.third, place: 3 })}</div>`
      : '';
    const prize = board.crowned.prizeXp ? ` <span class="potm-prize">${escapeHtml(t('potmPrize').replace('{n}', String(board.crowned.prizeXp)))}</span>` : '';
    crowned.innerHTML = `<strong>${escapeHtml(t('potmCrowned').replace('{name}', board.crowned.name || ''))}</strong>` + prize + (board.crowned.month ? ` <span class="dim">${escapeHtml(potmMonthName(board.crowned.month))}</span>` : '') + potmRowHtml({ ...board.crowned, place: 1 }) + second + third;
  } else crowned.classList.add('hidden');
  const fullTb = $('potm-tiebreak-full');
  if (board.tiebreak && board.tiebreak.status === 'pending') {
    fullTb.classList.remove('hidden');
    fullTb.innerHTML = `<strong>${escapeHtml(t('potmTiebreakPending'))}</strong>` + (board.tiebreak.month ? `<span class="dim"> · ${escapeHtml(potmMonthName(board.tiebreak.month))}</span>` : '') + (board.tiebreak.players || []).map((p) => potmRowHtml(p)).join('')
      + potmSlotPickerHtml(board.tiebreak, board.you && board.you.accountId)
      + (board.tiebreak.agreedAt ? `<p class="potm-watching">${escapeHtml(potmWatchingLabel(board.tiebreak.watchingCount))}</p>` : '');
  } else fullTb.classList.add('hidden');
  if ($('potm-month-label')) $('potm-month-label').textContent = t('potmThisMonth');
  const list = $('potm-leaders');
  list.innerHTML = potmPlaceRows(board.leaders).map((row) => {
    const adminBtn = board.you && board.you.admin && row.hasPhoto
      ? `<button class="small" type="button" data-potm-admin-remove="${escapeHtml(row.accountId)}">${escapeHtml(t('potmPhotoRemove'))}</button>`
      : '';
    return `<li>${potmRowHtml(row, adminBtn)}</li>`;
  }).join('');
  const box = $('potm-photo-box');
  const signed = !!(board.you && board.you.signedIn);
  box.classList.toggle('hidden', !signed);
  if (signed) paintPotmPhotoBox(board.you);
}
function paintPotmPhotoBox(you) {
  const hasPhoto = !!(you && you.hasPhoto && you.photoUrl);
  const preview = $('potm-photo-preview');
  if (preview) {
    preview.innerHTML = hasPhoto
      ? `<img class="potm-avatar" src="${escapeHtml(you.photoUrl)}" alt="">`
      : '';
    preview.classList.toggle('hidden', !hasPhoto);
  }
  const pick = $('btn-potm-photo-pick');
  if (pick) pick.textContent = hasPhoto ? t('potmPhotoChange') : t('potmPhotoAdd');
  const remove = $('btn-potm-photo-remove');
  if (remove) remove.classList.toggle('hidden', !hasPhoto);
}
async function openPotmPanel() {
  await loadPlayerOfMonth();
  paintPotmPanel(potmState);
  $('potm-panel').classList.remove('hidden');
}
if ($('btn-potm-open')) $('btn-potm-open').onclick = () => openPotmPanel();
if ($('btn-potm-back')) $('btn-potm-back').onclick = () => $('potm-panel').classList.add('hidden');
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-potm-slot]');
  if (!btn || btn.disabled) return;
  const slot = Number(btn.getAttribute('data-potm-slot'));
  const tb = potmState && potmState.tiebreak;
  const me = potmState && potmState.you && potmState.you.accountId;
  if (!tb || !me) return;
  const mine = new Set((tb.picks && tb.picks[me]) || []);
  if (mine.has(slot)) mine.delete(slot);
  else if (mine.size < 2) mine.add(slot);
  tb.picks = { ...(tb.picks || {}), [me]: [...mine] };
  if (mine.size === 2) await postJson('/api/player-of-month/pick', { slots: [...mine] });
  if (mine.size === 2) await renderPlayerOfMonth();
  else {
    if ($('lobby-potm-slots')) $('lobby-potm-slots').innerHTML = potmSlotPickerHtml(tb, me);
    if ($('potm-tiebreak-full') && !$('potm-panel').classList.contains('hidden')) paintPotmPanel(potmState);
  }
});
if ($('btn-potm-sit')) $('btn-potm-sit').onclick = async () => {
  const res = await postJson('/api/player-of-month/sit', { lobbyToken: state.lobbyToken }).then((r) => r.json()).catch(() => null);
  if (res && res.code && res.seatId) enterTableRoom(res.code, res.seatId);
};
if ($('btn-potm-watch')) $('btn-potm-watch').onclick = async () => {
  const res = await postJson('/api/player-of-month/watch', { lobbyToken: state.lobbyToken, name: state.lobbyName }).then((r) => r.json()).catch(() => null);
  if (res && res.code && res.seatId) enterTableRoom(res.code, res.seatId);
};
if ($('btn-potm-photo-pick')) $('btn-potm-photo-pick').onclick = () => {
  if ($('potm-photo-input')) $('potm-photo-input').click();
};
if ($('potm-photo-input')) $('potm-photo-input').onchange = async () => {
  const file = $('potm-photo-input').files && $('potm-photo-input').files[0];
  if (!file) return;
  const buf = await file.arrayBuffer();
  const res = await fetch('/api/player-photo', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: buf }).then((r) => r.json()).catch(() => null);
  $('potm-photo-msg').textContent = res && res.ok ? t('potmPhotoSaved') : t('potmPhotoFail');
  await loadPlayerOfMonth();
  paintPotmPanel(potmState);
  renderPlayerOfMonth();
};
if ($('btn-potm-photo-remove')) $('btn-potm-photo-remove').onclick = async () => {
  await fetch('/api/player-photo', { method: 'DELETE' });
  $('potm-photo-msg').textContent = t('potmPhotoRemoved');
  await loadPlayerOfMonth();
  paintPotmPanel(potmState);
};
if ($('potm-leaders')) $('potm-leaders').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-potm-admin-remove]');
  if (!btn) return;
  await postJson('/api/player-photo/remove', { accountId: btn.getAttribute('data-potm-admin-remove') });
  await loadPlayerOfMonth();
  paintPotmPanel(potmState);
});
fillClassicThumbs();
