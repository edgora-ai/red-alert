// Canonical Server Domain State Enums (Single Source of Truth for Live Arena & Broadcast Kernel)
// Prevents scattered bare-string state drift across ArenaManager, Director, AnchorAgent & LiveConnectors.

export const ROOM_STATUS = Object.freeze({
  WAITING: 'waiting',
  RUNNING: 'running',
  ENDED: 'ended',
  DELETED: 'deleted',
});

export const LAN_ROOM_STATUS = Object.freeze({
  LOBBY: 'lobby',
  PLAYING: 'playing',
  ENDED: 'ended',
});

export const DIRECTOR_PHASE = Object.freeze({
  CALM: 'CALM',
  TENSION: 'TENSION',
  CLASH: 'CLASH',
  CLIMAX: 'CLIMAX',
});

export const CONNECT_STATE = Object.freeze({
  DISCONNECTED: 'disconnected',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  RECONNECTING: 'reconnecting',
  ERROR: 'error',
});

export const ANCHOR_SPEAKER = Object.freeze({
  LEAD: 'lead',
  COHOST: 'cohost',
  BLUE: 'blue',
  RED: 'red',
});

export const ANCHOR_MOOD = Object.freeze({
  CALM: 'calm',
  VIP: 'vip',
  POLL: 'poll',
  ROAST: 'roast',
  HYPE: 'hype',
  KARMA: 'karma',
  EPIC: 'epic',
});
