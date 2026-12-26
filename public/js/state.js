    const initialUrlRoom = new URLSearchParams(window.location.search).get('room') || '';
    const socket = io({ query: initialUrlRoom ? { room: initialUrlRoom } : {} });
    let currentRoomCode = 'MAIN';

    let myTeam = null;
    let rows = 5;
    let cols = 20;
    let baseMaxHp = 1000;
    let mobs = [];
    let mobMap = new Map();
    let modeModifiers = {};
    let assetManifest = { mobs: {} };
    let availableSprites = {};
    let selectedMobId = null;
    let selectedMode = 'tower';
    let activeFilter = 'all';
    let lastCooldowns = {};
    let lastPoints = { 1: 350, 2: 350 };
    let errTimer = null;
    let starterOptions = [350, 700, 1200];
    let baseHpOptions = [1000, 1500, 2500];
    let draftSettings = { starterPoints: 350, baseMaxHp: 1000, aiLevel: null, deckMode: 'faction' };
    let deckMode = 'faction';
    let teamFactions = { 1: 'human', 2: 'zombie' };
    let aliveLegendaries = { 1: 0, 2: 0 };
    const LEGENDARY_COST_SCALE_PER_ALIVE = 0.35;
    const FACTION_META = {
      plant:  { icon: '🌿', label: 'Plant' },
      zombie: { icon: '🧟', label: 'Zombie' },
      human:  { icon: '🪖', label: 'Human' },
      robot:  { icon: '🤖', label: 'Robot' },
    };
    let lastChestSig = '';
    let lastReadyFactionsKey = '';
    let lastGameStatus = 'waiting';
    let lastShotSfxTime = 0;

