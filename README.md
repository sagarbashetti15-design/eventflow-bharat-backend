# eventflow-bharat-backend
Backend for EventFlow Bharat SaaS

## Surprise College Project Add-on: Community Help Board
A lightweight public-help module where citizens can post urgent requests (blood donation, medicine pickup, food support, disaster assistance) and volunteers can respond quickly.

### New endpoints
- `GET /community/requests` - list help requests (optional filters: `city`, `help_type`, `status`)
- `POST /community/requests` - create a request
- `GET /community/requests/:id` - view request with volunteer count
- `POST /community/requests/:id/volunteer` - volunteer for a request (emails requester)


## Deploy (Render)
1. Push this repository to GitHub.
2. In Render, choose **Blueprint** deploy and select this repository.
3. Render reads `render.yaml` and creates the Node web service.
4. Set required secret env vars in Render dashboard (`DATABASE_URL`, `JWT_SECRET`, SMTP, Razorpay keys).
5. Deploy and test:
   - `GET /community/requests`
   - `POST /community/requests`

### Local run
```bash
cp .env.example .env
npm install
npm start
```
