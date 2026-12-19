export const TESTIDS = {
  socketStatus: 'socket-status',
  mapCanvas: 'map-canvas',
  mapViewToggle: 'map-view-toggle',
  mapView2d: 'map-view-2d',
  mapView3d: 'map-view-3d',
  telemetryBattery: 'telemetry-battery',
  telemetryAltRlt: 'telemetry-alt-rlt',
  telemetryAltAgl: 'telemetry-alt-agl',
  telemetryAltAsl: 'telemetry-alt-asl',
  telemetryHSpeed: 'telemetry-hspeed',
  telemetryVSpeed: 'telemetry-vspeed',
  telemetryWind: 'telemetry-wind',
  telemetryHomeDistance: 'telemetry-home-distance',
  telemetryHeading: 'telemetry-heading',
  telemetryDroneId: 'telemetry-drone-id',
  telemetryCoords: 'telemetry-coords',
  telemetryFreshness: 'telemetry-freshness',
  telemetryLastUpdate: 'telemetry-last-update',
  telemetryExtras: 'telemetry-extras',
  statusFlight: 'status-flight',
  videoPlayer: 'video-player',
  videoState: 'video-state',
  videoHeaderLabel: 'video-header-label',
  videoDroneSelect: 'video-drone-select',
  alertToast: 'alert-toast',

  // Session & Lobby
  loginForm: 'login-form',
  loginNameInput: 'login-name-input',
  loginRoleSelect: 'login-role-select',
  loginSubmit: 'login-submit',
  currentUserBadge: 'current-user-badge',
  signOutBtn: 'sign-out-btn',

  incidentCreateForm: 'incident-create-form',
  incidentTitleInput: 'incident-title-input',
  incidentDescInput: 'incident-desc-input',
  incidentCreateBtn: 'incident-create-btn',
  incidentListActive: 'incident-list-active',
  incidentListEnded: 'incident-list-ended',

  // Workspace
  workspaceHeader: 'workspace-header',
  workspaceIncidentTitle: 'workspace-incident-title',
  workspaceIncidentStatus: 'workspace-incident-status',
  workspaceMemberCount: 'workspace-member-count',
  backToLobbyBtn: 'back-to-lobby-btn',
  leaveIncidentBtn: 'leave-incident-btn',
  endIncidentBtn: 'end-incident-btn',

  // Map collaboration
  placeMarkerToggle: 'place-marker-toggle',
  markerForm: 'marker-form',
  markerTitleInput: 'marker-title-input',
  markerCategorySelect: 'marker-category-select',
  markerLatInput: 'marker-lat-input',
  markerLonInput: 'marker-lon-input',
  markerDescInput: 'marker-desc-input',
  markerSubmitBtn: 'marker-submit-btn',
  markerList: 'marker-list',

  // Comms & Timeline
  tabComms: 'tab-comms',
  tabTimeline: 'tab-timeline',
  tabMarkers: 'tab-markers',
  tabMembers: 'tab-members',
  participantList: 'participant-list',
  chatRecipientSelect: 'chat-recipient-select',
  chatInput: 'chat-input',
  chatSendBtn: 'chat-send-btn',
  chatMessages: 'chat-messages',
  timelineList: 'timeline-list',
  actionBanner: 'action-banner',
} as const;

export const deviceRowTestId = (id: string) => `device-row-${id}`;
export const incidentCardTestId = (id: string) => `incident-card-${id}`;
export const joinIncidentTestId = (id: string) => `join-incident-${id}`;
export const reviewIncidentTestId = (id: string) => `review-incident-${id}`;
export const markerRowTestId = (id: string) => `marker-row-${id}`;
