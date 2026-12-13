import { useState, useEffect, useMemo } from 'react';
import {
  getCalisanlar, getProjeler, getTakipByDateRange, getTahsilatlar,
  createTahsilat, gunlukMaliyet, formatTarih, toISODate,
} from '../lib/airtable';
import Spinner from '../components/Spinner';
import KayitFormModal from '../components/KayitFormModal';

const para = (n) => `${n.toLocaleString('tr-TR')} ₺`;
const topla = (liste, alan) => liste.reduce((s, x) => s + (x[alan] || 0), 0);
const kalanEtiketi = (n) => (n > 0 ? 'Kalan alacak' : n < 0 ? 'Fazla tahsilat' : 'Tahsilat tamam');
const kalanRengi = (n) => (n > 0 ? 'var(--warn)' : n < 0 ? 'var(--ok)' : 'var(--ink-mute)');

export default function SantiyeRaporu() {
  const [veri, setVeri] = useState(null);
  const [hata, setHata] = useState(null);
  const [seciliId, setSeciliId] = useState(null);
  const [filtre, setFiltre] = useState('hepsi');

  useEffect(() => {
    async function yukle() {
      try {
        const [calisanlar, projeler, takipler, tahsilatlar] = await Promise.all([
          getCalisanlar(),
          getProjeler(),
          getTakipByDateRange('0000-01-01', '9999-12-31'),
          getTahsilatlar(),
        ]);
        setVeri({ calisanlar, projeler, takipler, tahsilatlar });
      } catch (e) {
        setHata(e.message);
      }
    }
    yukle();
  }, []);

  // Her şantiyenin kayıtları ve tüm zamanların toplamları (bugüne kadar)
  const santiyeler = useMemo(() => {
    if (!veri) return [];
    const bugun = toISODate(new Date());
    const calisanMap = Object.fromEntries(veri.calisanlar.map((c) => [c.id, c]));

    return veri.projeler
      .map((proje) => {
        const kayitlar = veri.takipler
          .filter((t) => t.projeId === proje.id && t.calisanId)
          .map((t) => {
            const calisan = calisanMap[t.calisanId];
            return { ...t, calisan, maliyet: gunlukMaliyet(calisan?.maas) };
          });
        const yapilan = kayitlar.filter((k) => k.tarih <= bugun);
        const tahsilatlar = veri.tahsilatlar.filter((t) => t.projeId === proje.id);
        const maliyet = topla(yapilan, 'maliyet');
        const tahsilat = topla(tahsilatlar, 'tutar');
        return {
          proje,
          kayitlar,
          tahsilatlar,
          gun: yapilan.length,
          maliyet,
          tahsilat,
          kalan: maliyet - tahsilat,
          sonTarih: yapilan.reduce((son, k) => (k.tarih > son ? k.tarih : son), ''),
        };
      })
      .sort((a, b) => (b.proje.aktif - a.proje.aktif) || b.sonTarih.localeCompare(a.sonTarih));
  }, [veri]);

  const secili = santiyeler.find((s) => s.proje.id === seciliId);

  function sec(id) {
    setSeciliId(id);
    window.scrollTo(0, 0);
  }

  async function tahsilatEkle(kayit) {
    const yeni = await createTahsilat({ projeId: seciliId, ...kayit });
    setVeri((v) => ({ ...v, tahsilatlar: [yeni, ...v.tahsilatlar] }));
  }

  if (hata) {
    return <div className="sy-banner sy-banner--err">Hata: {hata}</div>;
  }

  if (!veri) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <Spinner size="lg" />
          <p className="text-slate-400 text-sm mt-3">Şantiyeler yükleniyor…</p>
        </div>
      </div>
    );
  }

  if (secili) {
    return <SantiyeDetay santiye={secili} onGeri={() => sec(null)} onTahsilatEkle={tahsilatEkle} />;
  }

  const aktifSayisi = santiyeler.filter((s) => s.proje.aktif).length;
  const filtreler = [
    ['hepsi', 'Hepsi', santiyeler.length],
    ['aktif', 'Aktif', aktifSayisi],
    ['pasif', 'Pasif', santiyeler.length - aktifSayisi],
  ];
  const gorunen = santiyeler.filter((s) => filtre === 'hepsi' || s.proje.aktif === (filtre === 'aktif'));

  return (
    <div>
      <div className="sy-page-head">
        <div>
          <h1>Şantiye Raporu</h1>
          <p>Ayrıntılı rapor için bir şantiyeye dokunun.</p>
        </div>
        <div className="sy-page-head__right">
          {filtreler.map(([id, ad, sayi]) => (
            <button key={id} className="sy-chip" aria-pressed={filtre === id} onClick={() => setFiltre(id)}>
              {ad} · {sayi}
            </button>
          ))}
        </div>
      </div>

      {gorunen.length === 0 ? (
        <p style={{ color: 'var(--ink-mute)' }}>Gösterilecek şantiye yok.</p>
      ) : (
        <div className="sy-site-grid">
          {gorunen.map(({ proje, gun, maliyet, tahsilat, kalan, sonTarih }) => (
            <button
              key={proje.id}
              className="sy-site-card"
              style={{ opacity: proje.aktif ? 1 : 0.65 }}
              onClick={() => sec(proje.id)}
            >
              <div className="sy-site-card__head">
                <div style={{ minWidth: 0 }}>
                  <h3>{proje.ad}</h3>
                  <p>{proje.musteri || 'Müşteri girilmemiş'}</p>
                </div>
                <span className={`sy-badge${proje.aktif ? ' sy-badge--ok' : ''}`}>
                  {proje.aktif ? 'Aktif' : 'Pasif'}
                </span>
              </div>
              <dl className="sy-site-card__stats">
                <div><dt>İşçi-gün</dt><dd>{gun}</dd></div>
                <div><dt>Firma maliyeti</dt><dd>{para(maliyet)}</dd></div>
                <div><dt>Tahsilat</dt><dd>{para(tahsilat)}</dd></div>
                <div>
                  <dt>{kalanEtiketi(kalan)}</dt>
                  <dd style={{ color: kalanRengi(kalan) }}>{para(Math.abs(kalan))}</dd>
                </div>
              </dl>
              <div className="sy-site-card__foot">
                <span>{sonTarih ? `Son çalışma: ${formatTarih(sonTarih)}` : 'Henüz çalışma yok'}</span>
                <span aria-hidden="true">→</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SantiyeDetay({ santiye, onGeri, onTahsilatEkle }) {
  const { proje, kayitlar, tahsilatlar } = santiye;
  const [baslangic, setBaslangic] = useState('');
  const [bitis, setBitis] = useState('');
  const [modal, setModal] = useState(false);

  const bugun = toISODate(new Date());
  const ayBasi = `${bugun.slice(0, 7)}-01`;
  const aralikta = (t) => (!baslangic || t.tarih >= baslangic) && (!bitis || t.tarih <= bitis);

  const donemKayitlari = kayitlar.filter(aralikta);
  const yapilan = donemKayitlari.filter((k) => k.tarih <= bugun);
  const donemTahsilatlari = tahsilatlar.filter(aralikta);

  // Çalışan bazında toplam
  const calisanMap = {};
  for (const k of yapilan) {
    const c = (calisanMap[k.calisanId] ||= { id: k.calisanId, calisan: k.calisan, gun: 0, maliyet: 0, son: '' });
    c.gun += 1;
    c.maliyet += k.maliyet;
    if (k.tarih > c.son) c.son = k.tarih;
  }
  const calisanlar = Object.values(calisanMap).sort((a, b) => b.gun - a.gun);

  // Gün gün kimler çalıştı (ileri tarihli atamalar "Planlandı" olarak görünür)
  const gunMap = {};
  for (const k of donemKayitlari) (gunMap[k.tarih] ||= []).push(k);
  const gunler = Object.entries(gunMap).sort((a, b) => b[0].localeCompare(a[0]));

  const adSoyad = (c) => (c ? `${c.ad} ${c.soyad}` : 'Bilinmeyen çalışan');
  const tumZamanlar = !baslangic && !bitis;
  const buAy = baslangic === ayBasi && bitis === bugun;

  return (
    <div>
      <button className="sy-btn-ghost" onClick={onGeri} style={{ marginBottom: 16 }}>← Tüm şantiyeler</button>

      <div className="sy-page-head">
        <div>
          <h1>
            {proje.ad}
            <span className={`sy-badge${proje.aktif ? ' sy-badge--ok' : ''}`}>{proje.aktif ? 'Aktif' : 'Pasif'}</span>
          </h1>
          <p>{proje.musteri ? `Müşteri: ${proje.musteri}` : 'Müşteri girilmemiş'}</p>
        </div>
        <button className="sy-btn-primary" onClick={() => setModal(true)}>+ Tahsilat Ekle</button>
      </div>

      {/* Genel hesap: tarih filtresinden etkilenmez */}
      <h2 className="sy-section-title">Genel durum · tüm zamanlar</h2>
      <div className="sy-kpis sy-kpis--money">
        <Kutu etiket="İşçi-gün" deger={santiye.gun} />
        <Kutu etiket="Firma maliyeti" deger={para(santiye.maliyet)} />
        <Kutu etiket="Tahsilat" deger={para(santiye.tahsilat)} />
        <Kutu etiket={kalanEtiketi(santiye.kalan)} deger={para(Math.abs(santiye.kalan))} renk={kalanRengi(santiye.kalan)} />
      </div>

      <div className="sy-filter-bar">
        <button className="sy-chip" aria-pressed={tumZamanlar} onClick={() => { setBaslangic(''); setBitis(''); }}>
          Tüm zamanlar
        </button>
        <button className="sy-chip" aria-pressed={buAy} onClick={() => { setBaslangic(ayBasi); setBitis(bugun); }}>
          Bu ay
        </button>
        <label>Başlangıç <input type="date" value={baslangic} onChange={(e) => setBaslangic(e.target.value)} /></label>
        <label>Bitiş <input type="date" value={bitis} onChange={(e) => setBitis(e.target.value)} /></label>
      </div>
      {!tumZamanlar && (
        <p className="sy-period-summary">
          Seçili dönem: <b>{yapilan.length}</b> işçi-gün · <b>{para(topla(yapilan, 'maliyet'))}</b> maliyet ·{' '}
          <b>{para(topla(donemTahsilatlari, 'tutar'))}</b> tahsilat
        </p>
      )}

      <section className="sy-section">
        <h2 className="sy-section-title">Çalışanlar ({calisanlar.length})</h2>
        {calisanlar.length === 0 ? (
          <p className="sy-empty">Bu dönemde çalışma yok.</p>
        ) : (
          <div className="sy-table-wrap">
            <table className="sy-table">
              <thead>
                <tr><th>Çalışan</th><th>Gün</th><th>Son çalışma</th><th>Firma maliyeti</th></tr>
              </thead>
              <tbody>
                {calisanlar.map(({ id, calisan, gun, maliyet, son }) => (
                  <tr key={id}>
                    <td>
                      <b>{adSoyad(calisan)}</b>
                      <small>{gunlukMaliyet(calisan?.maas).toLocaleString('tr-TR')} ₺/gün{calisan?.aktif === false ? ' · Pasif' : ''}</small>
                    </td>
                    <td>{gun}</td>
                    <td>{formatTarih(son)}</td>
                    <td>{para(maliyet)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sy-section">
        <h2 className="sy-section-title">Günlük çalışma ({gunler.length} gün)</h2>
        {gunler.length === 0 ? (
          <p className="sy-empty">Bu dönemde atama yok.</p>
        ) : (
          <div className="sy-daylog">
            {gunler.map(([tarih, liste]) => (
              <div key={tarih} className="sy-daylog__row">
                <div className="sy-daylog__date">
                  <b>{formatTarih(tarih)}</b>
                  <small>{liste.length} kişi{tarih > bugun ? ' · Planlandı' : ''}</small>
                </div>
                <div className="sy-daylog__people">
                  {liste.map((k) => <span key={k.id}>{adSoyad(k.calisan)}</span>)}
                </div>
                <div className="sy-daylog__cost">{para(topla(liste, 'maliyet'))}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="sy-section">
        <h2 className="sy-section-title">Tahsilatlar ({donemTahsilatlari.length})</h2>
        {donemTahsilatlari.length === 0 ? (
          <p className="sy-empty">Bu dönemde tahsilat yok.</p>
        ) : (
          <div className="sy-table-wrap">
            <table className="sy-table">
              <thead>
                <tr><th>Tarih</th><th>Açıklama</th><th>Tutar</th></tr>
              </thead>
              <tbody>
                {[...donemTahsilatlari].sort((a, b) => b.tarih.localeCompare(a.tarih)).map((t) => (
                  <tr key={t.id}>
                    <td>{formatTarih(t.tarih)}</td>
                    <td>{t.aciklama || '—'}</td>
                    <td style={{ color: 'var(--ok)', fontWeight: 600 }}>{para(t.tutar)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modal && (
        <KayitFormModal
          baslik={`Tahsilat Ekle — ${proje.ad}`}
          onKaydet={onTahsilatEkle}
          onKapat={() => setModal(false)}
        />
      )}
    </div>
  );
}

function Kutu({ etiket, deger, renk }) {
  return (
    <div className="sy-kpi">
      <div className="sy-kpi__label">{etiket}</div>
      <div className="sy-kpi__value" style={{ color: renk }}>{deger}</div>
    </div>
  );
}
