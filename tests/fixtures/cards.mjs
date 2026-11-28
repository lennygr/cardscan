// Biglietti sintetici per i test (solo cartella test, mai nell'app).
// Ogni biglietto: HTML del fronte, eventuale retro, valori attesi principali.

const LIGHT = ['#F6D44A', '#A6E39A', '#93D2F5'];
/** Lettere colorate chiare a rotazione (giallo, verde chiaro, azzurro). */
function rainbow(word) {
  return [...word].map((ch, i) => `<span style="color:${LIGHT[i % LIGHT.length]}">${ch}</span>`).join('');
}

export const cards = [
  {
    id: 'rossi',
    font: 'Inter',
    front: `
      <div class="top"><div class="logo">ACME Impianti S.r.l.</div></div>
      <div class="name">Mario Rossi</div>
      <div class="role">Responsabile Commerciale</div>
      <div class="info">
        Via Giuseppe Verdi, 12<br>20121 Milano (MI)<br>
        Tel. 02 8765 4321<br>Cell. 333 123 4567<br>
        mario.rossi@acmeimpianti.it<br>www.acmeimpianti.it
      </div>`,
    back: `
      <div class="center"><div class="logo big">ACME Impianti S.r.l.</div>
      <div class="info">Impianti elettrici e domotica<br>P.IVA 01234567890</div></div>`,
    expected: {
      firstName: 'Mario', lastName: 'Rossi', company: 'ACME Impianti S.r.l.', email: 'mario.rossi@acmeimpianti.it',
      phone: '+390287654321', mobile: '+393331234567', city: 'Milano', postalCode: '20121',
    },
  },
  {
    id: 'bianchi',
    font: 'DejaVu Serif',
    front: `
      <div class="name">BIANCHI Laura</div>
      <div class="role">Area Manager</div>
      <div class="logo">Bianchi &amp; Figli S.n.c.</div>
      <div class="info">Piazza Garibaldi 3 - 10121 Torino (TO)<br>
      T. 011 555 1234 &nbsp;|&nbsp; M. 347 987 6543<br>laura.bianchi@bianchiefigli.com</div>`,
    expected: { firstName: 'Laura', lastName: 'Bianchi', email: 'laura.bianchi@bianchiefigli.com', mobile: '+393479876543', city: 'Torino' },
  },
  {
    id: 'smith',
    font: 'Carlito',
    front: `
      <div class="logo">Northwind Trading Ltd</div>
      <div class="name">John Smith</div>
      <div class="role">Sales Director</div>
      <div class="info">221 Baker Street<br>London NW1 6XE<br>United Kingdom<br>
      Phone: +44 20 7946 0958<br>john.smith@northwind.co.uk</div>`,
    expected: { firstName: 'John', lastName: 'Smith', email: 'john.smith@northwind.co.uk', phone: '+442079460958', company: 'Northwind Trading Ltd' },
  },
  {
    id: 'deluca',
    font: 'FreeSans',
    front: `
      <div class="logo">De Luca Arredamenti Srl</div>
      <div class="name">Giovanni De Luca</div>
      <div class="role">Titolare</div>
      <div class="info">Corso Italia 45, 50123 Firenze (FI)<br>Tel 055 212121 &nbsp; Fax 055 212122<br>g.deluca@delucaarredamenti.it</div>`,
    expected: { firstName: 'Giovanni', lastName: 'De Luca', email: 'g.deluca@delucaarredamenti.it', phone: '+3905521212' + '1' },
  },
  {
    id: 'vertical',
    font: 'Inter',
    vertical: true,
    front: `
      <div class="logo">Orion S.p.A.</div>
      <div class="name">Chiara Russo</div>
      <div class="role">Marketing Manager</div>
      <div class="info">Tel. 06 456 7890<br>chiara.russo@orion.it</div>`,
    expected: { firstName: 'Chiara', lastName: 'Russo', email: 'chiara.russo@orion.it', phone: '+39064567890' },
  },
  // Logo con lettere chiare multicolori (giallo, verde chiaro, azzurro) e foto su sfondo testurizzato
  {
    id: 'arcobaleno',
    font: 'DejaVu Sans',
    textured: true,
    front: `
      <div class="logo color">${rainbow('Arcobaleno')}</div>
      <div class="role">di Paolo Neri &amp; C. snc</div>
      <div class="info">
        Via Roma 8<br>27100 Pavia (PV)<br>
        tel 0382 123456<br>info@arcobaleno.it<br>www.arcobaleno.it<br>
        C.F. e P.I. IT 1 2 3 4 5 6 7 8 9 0 3
      </div>`,
    expected: {
      company: 'Arcobaleno', firstName: 'Paolo', lastName: 'Neri', phone: '+390382123456', email: 'info@arcobaleno.it',
      website: 'www.arcobaleno.it', street: 'Via Roma 8', postalCode: '27100', city: 'Pavia', province: 'PV',
    },
  },
  {
    id: 'girasole',
    font: 'Liberation Sans',
    textured: true,
    front: `
      <div class="logo color">${rainbow('Girasole')}</div>
      <div class="name">Sara Conti</div>
      <div class="role">Titolare</div>
      <div class="info">
        Corso Cavour 21<br>43121 Parma (PR)<br>
        Cell. 340 555 1234<br>sara.conti@girasole.it<br>www.girasole.it
      </div>`,
    expected: {
      company: 'Girasole', firstName: 'Sara', lastName: 'Conti', title: 'Titolare', mobile: '+393405551234', email: 'sara.conti@girasole.it',
      street: 'Corso Cavour 21', postalCode: '43121', city: 'Parma', province: 'PR',
    },
  },
];

export function cardHtml(content, font, { vertical = false } = {}) {
  const [w, h] = vertical ? [600, 1050] : [1050, 600];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;background:#fff}
  .card{width:${w}px;height:${h}px;box-sizing:border-box;padding:56px 64px;font-family:'${font}';color:#1d1d1f;background:#fdfcf8;position:relative;overflow:hidden}
  .logo{font-size:38px;font-weight:700;color:#1C2B4A;margin-bottom:22px}
  .logo.big{font-size:52px}
  .logo.color{font-size:64px;font-weight:800;letter-spacing:2px}
  .name{font-size:42px;font-weight:600;margin-bottom:6px}
  .role{font-size:28px;color:#555;margin-bottom:22px}
  .info{font-size:26px;line-height:1.45}
  .center{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;text-align:center}
  </style></head><body><div class="card" id="card">${content}</div></body></html>`;
}

/** Pagina che simula una foto: biglietto ruotato leggermente, ombra, sfondo, rumore. */
export function photoHtml(dataUrl, { vertical = false, rotate = -3, textured = false } = {}) {
  const [w, h] = vertical ? [2250, 3000] : [3000, 2250];
  const cw = vertical ? 1300 : 2300;
  return `<!doctype html><html><head><style>
  html,body{margin:0}
  .bg{width:${w}px;height:${h}px;background:radial-gradient(circle at 30% 30%,#8a8f96,#4b4f55);display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden}
  img{width:${cw}px;transform:rotate(${rotate}deg);box-shadow:0 30px 60px rgba(0,0,0,.45);filter:brightness(.93) contrast(.92)}
  .bg.textured{background-color:#e8dcc2;background-image:repeating-linear-gradient(45deg,rgba(120,95,60,.22) 0 3px,rgba(255,255,255,.18) 3px 7px),repeating-linear-gradient(-45deg,rgba(90,70,40,.18) 0 2px,rgba(255,250,235,.2) 2px 6px),radial-gradient(circle at 70% 40%,#f3ead6,#cbbb98)}
  .shade{position:absolute;inset:0;background:linear-gradient(110deg,rgba(0,0,0,0) 40%,rgba(0,0,0,.18) 100%)}
  </style></head><body><div class="bg${textured ? ' textured' : ''}" id="bg"><img src="${dataUrl}"><div class="shade"></div></div></body></html>`;
}
