# AR 129 live 

A browser-based hangout for two friends: live video/audio and a shared tic-tac-toe game. It can be installed from Chrome when deployed over HTTPS.

## Run locally

1. Install Node.js 18 or newer.
2. From this folder, run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000` in Chrome.
5. Join a room, then share the invite with a friend.

Allow camera and microphone access when Chrome asks. For friends connecting over the internet, deploy the app behind HTTPS; browsers only allow camera/microphone access on HTTPS or `localhost`. The app uses a public STUN server for WebRTC; some networks also require a TURN relay to connect.

## GitHub sign-in

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the server environment before starting the app. For local testing, run:

```sh
VITE_SUPABASE_URL=https://frkskfspunayclkiwdmk.supabase.co VITE_SUPABASE_ANON_KEY=your-anon-key npm start
```

In Supabase, enable GitHub under **Authentication → Providers** and enter your GitHub OAuth app's client ID and secret. Set the GitHub OAuth app callback URL to `https://frkskfspunayclkiwdmk.supabase.co/auth/v1/callback`, then add `https://gitreverse.com/auth/callback` and `http://localhost:3000/auth/callback` to Supabase's allowed redirect URLs. The Supabase anon key is intended for browser use; never use a service-role key here.

## Notes

- Rooms support two people and exist only while at least one participant is connected.
- Video and audio are peer-to-peer through WebRTC. The server relays call setup messages, not media.
- Tic-tac-toe turns and board state are synchronized by the room server.
- GitHub sign-in identifies users but does not yet restrict room access or add persistent user data.
- The app does not connect to personal Gmail or WhatsApp accounts. The invite button uses the device's share sheet (which may offer WhatsApp) or copies a link; it never asks for account passwords.
- Admin accounts, admissions/admit-card workflows, and business/team management are not implemented in this starter.
