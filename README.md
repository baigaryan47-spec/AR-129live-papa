# AR 129 live 

A browser-based hangout for two friends: live video/audio and a shared tic-tac-toe game. It can be installed from Chrome when deployed over HTTPS.

## Run locally

1. Install Node.js 18 or newer.
2. From this folder, run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000` in Chrome.
5. Join a room, then share the invite with a friend.

Allow camera and microphone access when Chrome asks. For friends connecting over the internet, deploy the app behind HTTPS; browsers only allow camera/microphone access on HTTPS or `localhost`. The app uses a public STUN server for WebRTC; some networks also require a TURN relay to connect.

## Notes

- Rooms support two people and exist only while at least one participant is connected.
- Video and audio are peer-to-peer through WebRTC. The server relays call setup messages, not media.
- Tic-tac-toe turns and board state are synchronized by the room server.
- The server is a demo and does not include accounts, room passwords, or persistent game history.
- The app does not connect to personal Gmail or WhatsApp accounts. The invite button uses the device's share sheet (which may offer WhatsApp) or copies a link; it never asks for account passwords.
- Admin accounts, admissions/admit-card workflows, and business/team management are not implemented in this starter.
