/* The relay, and the ICE configuration the call screen hands to the browser.

   This is the same relay the old app has used since 14 December, copied from
   it: the same endpoints, the same long-lived credential, in the same place in
   the client. That credential is already public, because the old app's source
   is a public repository and its deployed file carries it, so keeping it here
   adds a second copy of something already in the open rather than a new
   exposure. It is a free plan with a 10 GB monthly cap, not a secret.

   Two facts to carry:
   - The credential expires on 2027-01-13. When it does, calls stop relaying
     until a new one is made in the Turnix project and dropped in below.
   - TLS on 443 comes first on purpose. Egyptian mobile and home networks
     commonly allow only outbound 443 and drop UDP, which is what made the
     first public relay fail for him ("relay 0") before Turnix.

   The old app keeps these as two constants so the urls list stays readable;
   the same shape is kept here. */

const TURN_USER = 'a02be1ae-3aac-4d64-9c26-3853178196aa';
const TURN_PASS = '39bb63a8d144cf2f2da59f611dcc35d2';

export const RELAY_EXPIRES = '2027-01-13';

export const ICE_SERVERS = [
  { urls: ['turns:eu-central.turnix.io:443?transport=tcp', 'turn:eu-central.turnix.io:3478?transport=tcp', 'turn:eu-central.turnix.io:3478?transport=udp'], username: TURN_USER, credential: TURN_PASS },
  { urls: 'stun:stun.turnix.io:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

/* One place to ask for the configuration, so the call screen never builds its
   own and a future move to short-lived credentials changes one function. */
export function iceConfig() {
  return { iceServers: ICE_SERVERS, iceCandidatePoolSize: 4, bundlePolicy: 'max-bundle' };
}
