const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const dbDir = path.join(__dirname, 'data');
fs.mkdirSync(dbDir, {recursive:true});
const db = new Database(path.join(dbDir, 'greenpixel.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL, price REAL NOT NULL, category TEXT NOT NULL, sales INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), game_id INTEGER NOT NULL REFERENCES games(id), amount REAL NOT NULL, purchased_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);
const count = db.prepare('SELECT COUNT(*) AS n FROM games').get().n;
if (!count) {
  const seed = [
    ['Minecraft','PC',29.99,'Sandbox'],['Fortnite','PC',0,'Shooter'],['Stardew Valley','PC',14.99,'Simulation'],['Valorant','PC',0,'Shooter'],['Terraria','PC',9.99,'Sandbox'],
    ['Astro Bot','PlayStation',59.99,'Adventure'],['Marvel’s Spider-Man 2','PlayStation',69.99,'Adventure'],['Rocket League','PlayStation',0,'Sports'],['Gran Turismo 7','PlayStation',69.99,'Racing'],
    ['Forza Horizon 5','Xbox',59.99,'Racing'],['Roblox','Xbox',0,'Casual'],['Halo Infinite Multiplayer','Xbox',0,'Shooter'],['Warframe','Xbox',0,'RPG'],
    ['Mario Kart 8 Deluxe','Nintendo',59.99,'Racing'],['Super Mario Odyssey','Nintendo',59.99,'Adventure'],['Animal Crossing: New Horizons','Nintendo',59.99,'Simulation'],
    ['Brawl Stars','Mobile',0,'Casual'],['Subway Surfers','Mobile',0,'Casual']
  ];
  const insert = db.prepare('INSERT INTO games(name,platform,price,category,sales) VALUES(?,?,?,?,?)');
  const tx = db.transaction(rows => rows.forEach((g,i)=>insert.run(...g,i===0?25:Math.max(0,18-i))));
  tx(seed);
}
const adminEmail = process.env.ADMIN_EMAIL || 'admin@admingp';
const adminPassword = process.env.ADMIN_PASSWORD || 'password123';
const existingAdmin = db.prepare('SELECT id FROM users WHERE email=?').get(adminEmail);
if (!existingAdmin) db.prepare('INSERT INTO users(email,password_hash,role) VALUES(?,?,?)').run(adminEmail,bcrypt.hashSync(adminPassword,12),'admin');

app.use(express.json({limit:'1mb'}));
app.use(session({
  store: new SQLiteStore({db:'sessions.sqlite',dir:dbDir}),
  secret: process.env.SESSION_SECRET || 'replace-this-session-secret-before-deployment',
  resave:false,saveUninitialized:false,
  cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:1000*60*60*24*7}
}));
app.use(express.static(path.join(__dirname)));
function requireUser(req,res,next){if(!req.session.user)return res.status(401).json({error:'Please sign in.'});next()}
function requireAdmin(req,res,next){if(!req.session.user||req.session.user.role!=='admin')return res.status(403).json({error:'Admin access required.'});next()}
app.get('/api/games',(req,res)=>res.json({games:db.prepare('SELECT * FROM games ORDER BY id').all()}));
app.post('/api/auth/register',async(req,res)=>{const email=String(req.body.email||'').trim().toLowerCase(),password=String(req.body.password||'');if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<8)return res.status(400).json({error:'Enter a valid email and a password of at least 8 characters.'});try{const info=db.prepare('INSERT INTO users(email,password_hash,role) VALUES(?,?,?)').run(email,await bcrypt.hash(password,12),'user');req.session.user={id:info.lastInsertRowid,email,role:'user'};res.json({user:req.session.user})}catch(e){res.status(409).json({error:'An account with that email already exists.'})}});
app.post('/api/auth/login',async(req,res)=>{const email=String(req.body.email||'').trim().toLowerCase(),password=String(req.body.password||''),user=db.prepare('SELECT * FROM users WHERE email=?').get(email);if(!user||!(await bcrypt.compare(password,user.password_hash)))return res.status(401).json({error:'Email or password is incorrect.'});req.session.user={id:user.id,email:user.email,role:user.role};res.json({user:req.session.user})});
app.get('/api/auth/me',(req,res)=>res.json({user:req.session.user||null}));
app.post('/api/auth/logout',(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.post('/api/admin/bootstrap', async (req, res) => {
  try {
    const token = String(req.body.token || '');
    const expectedToken = process.env.BOOTSTRAP_TOKEN || '';

    if (!expectedToken ||
        token.length !== expectedToken.length ||
        !crypto.timingSafeEqual(
          Buffer.from(token),
          Buffer.from(expectedToken)
        )) {
      return res.status(403).json({ error: 'Invalid setup token.' });
    }

    const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const password = String(process.env.ADMIN_PASSWORD || '');

    if (!email || !password) {
      return res.status(500).json({
        error: 'ADMIN_EMAIL and ADMIN_PASSWORD must be configured.'
      });
    }

    const existing = db.prepare(
      'SELECT id FROM users WHERE email = ?'
    ).get(email);

    if (existing) {
      db.prepare(
        'UPDATE users SET role = ?, password_hash = ? WHERE id = ?'
      ).run('admin', await bcrypt.hash(password, 12), existing.id);
    } else {
      db.prepare(
        'INSERT INTO users(email, password_hash, role) VALUES(?,?,?)'
      ).run(email, await bcrypt.hash(password, 12), 'admin');
    }

    req.session.user = {
      id: existing ? existing.id : db.prepare(
        'SELECT id FROM users WHERE email = ?'
      ).get(email).id,
      email,
      role: 'admin'
    };

    req.session.save(err => {
      if (err) return res.status(500).json({ error: 'Session error.' });
      res.json({ success: true, message: 'Admin account configured.' });
    });

  } catch (error) {
    res.status(500).json({ error: 'Admin setup failed.' });
  }
});
app.post('/api/purchases',requireUser,(req,res)=>{const game=db.prepare('SELECT * FROM games WHERE id=?').get(Number(req.body.gameId));if(!game)return res.status(404).json({error:'Game not found.'});const result=db.transaction(()=>{const p=db.prepare('INSERT INTO purchases(user_id,game_id,amount) VALUES(?,?,?)').run(req.session.user.id,game.id,game.price);db.prepare('UPDATE games SET sales=sales+1 WHERE id=?').run(game.id);return p.lastInsertRowid})();res.json({purchaseId:result,ok:true})});
app.get('/api/purchases/mine',requireUser,(req,res)=>{const purchases=db.prepare('SELECT p.id,p.amount,p.purchased_at AS purchasedAt,g.name AS gameName,g.platform FROM purchases p JOIN games g ON g.id=p.game_id WHERE p.user_id=? ORDER BY p.purchased_at DESC,p.id DESC').all(req.session.user.id);res.json({purchases})});
app.get('/api/admin/purchases',requireAdmin,(req,res)=>{const purchases=db.prepare('SELECT p.id,p.amount,p.purchased_at AS purchasedAt,u.email,g.name AS gameName,g.platform FROM purchases p JOIN users u ON u.id=p.user_id JOIN games g ON g.id=p.game_id ORDER BY p.purchased_at DESC,p.id DESC').all();res.json({purchases})});
app.post('/api/admin/games',requireAdmin,(req,res)=>{const {name,platform,price,category}=req.body;if(!String(name||'').trim()||!Number.isFinite(Number(price))||Number(price)<0)return res.status(400).json({error:'Provide a name and valid non-negative price.'});const info=db.prepare('INSERT INTO games(name,platform,price,category) VALUES(?,?,?,?)').run(String(name).trim(),String(platform),Number(price),String(category));res.json({id:info.lastInsertRowid})});
app.patch('/api/admin/games/:id',requireAdmin,(req,res)=>{const price=Number(req.body.price);if(!Number.isFinite(price)||price<0)return res.status(400).json({error:'Enter a valid price.'});const info=db.prepare('UPDATE games SET price=? WHERE id=?').run(price,Number(req.params.id));if(!info.changes)return res.status(404).json({error:'Game not found.'});res.json({ok:true})});
app.listen(PORT,()=>console.log(`GREENPIXEL running on http://localhost:${PORT}`));
