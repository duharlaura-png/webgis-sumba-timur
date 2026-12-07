
/* Web GIS Kabupaten Sumba Timur
   Pustaka: Leaflet 1.9.4
   Data: GeoJSON (EPSG:4326) hasil ekspor QGIS.
*/

'use strict';

// ---------- Peta dasar ----------

// Titik tengah awal peta di sekitar Waingapu
const map = L.map('map').setView([-9.65, 120.26], 9);

const osm = L.tileLayer(
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  {
    maxZoom: 19,
    referrerPolicy: 'strict-origin-when-cross-origin',
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }
).addTo(map);

L.control.scale({ imperial: false }).addTo(map);


// ---------- Konfigurasi ----------
// Nama berkas dan nama kolom dikumpulkan di satu tempat.
// Untuk wilayah lain, cukup ubah isi KONFIG (lihat Bagian 12).
const KONFIG = {
  fileKecamatan: 'data/kecamatan.geojson',
  fileDesa: 'data/desa.geojson',
  kolomKecamatan: 'nama_kecamatan',
  kolomDesa: 'nama_desa',
  kolomLuas: 'luas_ha',
  sumberData: 'Batas wilayah Kabupaten Sumba Timur, diolah di QGIS',
};

// Layer GeoJSON diisi setelah data selesai dimuat.
let desaLayer = null;
let kecamatanLayer = null;

// ---------- Memuat dan memeriksa data ----------
async function ambilGeoJSON(url) {
  const respons = await fetch(url);
  if (!respons.ok) {
    throw new Error(`${url} tidak dapat dimuat (HTTP ${respons.status}).`);
  }
  try {
    return await respons.json();
  } catch {
    throw new Error(`${url} bukan JSON yang valid.`);
  }
}

function periksaData(fc, nama, kolomWajib) {
  const sah = fc && fc.type === 'FeatureCollection' && Array.isArray(fc.features);
  if (!sah || fc.features.length === 0) {
    throw new Error(`${nama}: berkas bukan FeatureCollection atau tidak berisi objek.`);
  }
  const atribut = fc.features[0].properties || {};
  const hilang = kolomWajib.filter((k) => !(k in atribut));
  if (hilang.length > 0) {
    throw new Error(
      `${nama}: kolom ${hilang.join(', ')} tidak ada. ` +
      `Kolom yang ada: ${Object.keys(atribut).join(', ')}.`
    );
  }
}

function periksaKoordinat(layer, nama) {
  const b = layer.getBounds();
  const wajar =
    b.isValid() &&
    Math.abs(b.getNorth()) <= 90 && Math.abs(b.getSouth()) <= 90 &&
    Math.abs(b.getEast()) <= 180 && Math.abs(b.getWest()) <= 180;
  if (!wajar) {
    throw new Error(
      `${nama}: koordinat di luar rentang derajat. ` +
      'Kemungkinan berkas diekspor bukan dalam EPSG:4326.'
    );
  }
}

function tampilkanGalat(err) {
  console.error(err);
  const kotak = document.getElementById('pesan');
  let teks = `Data tidak dapat ditampilkan. Rincian: ${err.message} `;
  if (location.protocol === 'file:') {
    teks += 'Halaman dibuka lewat file://. ' +
      'Jalankan lewat server lokal, misalnya Live Server di VS Code.';
  }
  kotak.textContent = teks;
  kotak.hidden = false;

  const ringkasan = document.getElementById('ringkasan'); // ada mulai Bagian 9
  if (ringkasan) ringkasan.textContent = 'Data belum dapat ditampilkan.';
}

// ---------- Kelas luas (sama dengan Modul 10, Bagian 6.6) ----------
// Satu daftar dipakai untuk pewarnaan DAN legenda,
// sehingga keduanya selalu sama.
// Batas atas termasuk kelasnya: luas tepat 100 ha masuk kelas Kecil.
const KELAS = [
  { nama: 'Kecil', rentang: '< 100 ha', maks: 100, warna: '#FFFFB2' },
  { nama: 'Sedang', rentang: '100 - 300 ha', maks: 300, warna: '#FECC5C' },
  { nama: 'Luas', rentang: '300 - 1000 ha', maks: 1000, warna: '#FD8D3C' },
  { nama: 'Sangat luas', rentang: '> 1000 ha', maks: Infinity, warna: '#E31A1C' },
];

const KELAS_KOSONG = {
  nama: 'Tanpa data',
  rentang: 'luas tidak terbaca',
  warna: '#CCCCCC',
};

// Kecamatan yang sedang dipilih ('' berarti semua).
// Dipakai lagi di Bagian 9.
let kecamatanAktif = '';

function ambilLuas(atribut) {
  return parseFloat(atribut[KONFIG.kolomLuas]);
  // NaN bila kosong atau bukan angka
}

function kelasLuas(luas) {
  return KELAS.find((k) => luas <= k.maks) || KELAS_KOSONG;
}

function gayaDesa(feature) {
  const a = feature.properties;
  const aktif =
    kecamatanAktif === '' ||
    a[KONFIG.kolomKecamatan] === kecamatanAktif;

  return {
    fillColor: kelasLuas(ambilLuas(a)).warna,
    fillOpacity: aktif ? 0.8 : 0.12,
    color: '#8A8A8A',
    weight: 0.8,
    opacity: aktif ? 1 : 0.35,
  };
}

const GAYA_KECAMATAN = {
  fill: false,
  color: '#5C3A21',
  weight: 2.5,
};

// ---------- Interaksi: tooltip, popup, dan sorotan ----------
const fmt = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 2
});

// Isi berkas dimasukkan ke HTML, jadi karakter khusus diamankan lebih dulu.
function esc(teks) {
  const ganti = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return String(teks ?? '').replace(/[&<>"']/g, (c) => ganti[c]);
}

function isiPopup(a) {
  const luas = ambilLuas(a);
  const teksLuas = Number.isNaN(luas)
    ? 'tidak tersedia'
    : `${fmt.format(luas)} ha`;

  return `<b>${esc(a[KONFIG.kolomDesa])}</b><br>` +
    `Kecamatan ${esc(a[KONFIG.kolomKecamatan])}<br>` +
    `Luas: ${teksLuas}<br>` +
    `Kelas: ${esc(kelasLuas(luas).nama)}`;
}

function saatMouseMasuk(e) {
  e.target.setStyle({
    weight: 3,
    color: '#1F3A5F'
  });
  e.target.bringToFront();
  kecamatanLayer.bringToFront(); // batas kecamatan tetap di atas
}

function saatMouseKeluar(e) {
  desaLayer.resetStyle(e.target);
}

function padaSetiapDesa(feature, layer) {
  const a = feature.properties;

  layer.bindTooltip(esc(a[KONFIG.kolomDesa]), {
    sticky: true
  });

  layer.bindPopup(isiPopup(a));

  layer.on({
    mouseover: saatMouseMasuk,
    mouseout: saatMouseKeluar
  });
}

function padaSetiapKecamatan(feature, layer) {
  layer.bindTooltip(esc(feature.properties[KONFIG.kolomKecamatan]), {
    permanent: true,
    direction: 'center',
    className: 'label-kecamatan',
  });
}


// ---------- Kontrol peta: legenda, pilihan layer, dan filter kecamatan ----------


function buatLegenda() {
  const legenda = L.control({ position: 'bottomright' });

  legenda.onAdd = function () {
    const kotak = L.DomUtil.create('div', 'legenda');

    const baris = KELAS.map((k) =>
      `<div>
        <span class="kotak" style="background-color: ${k.warna};"></span>
        ${esc(k.nama)} (${esc(k.rentang)})
      </div>`
    );

    kotak.innerHTML =
      `<strong>Luas desa</strong><br>` + baris.join('');

    return kotak;
  };

  legenda.addTo(map);
}


function buatKontrolLayer() {
  L.control.layers(
    {
      'OpenStreetMap': osm,
      'Tanpa peta dasar': L.layerGroup()
    },
    {
      'Desa (kelas luas)': desaLayer,
      'Batas kecamatan': kecamatanLayer
    },
    { collapsed: false }
  ).addTo(map);
}

function perbaruiRingkasan() {
  const hitung = KELAS.map(() => 0);
  let jumlah = 0;
  let total = 0;

  desaLayer.eachLayer((layer) => {
    const a = layer.feature.properties;

    if (
      kecamatanAktif !== '' &&
      a[KONFIG.kolomKecamatan] !== kecamatanAktif
    ) return;

    const luas = ambilLuas(a);

    jumlah += 1;

    if (!Number.isNaN(luas)) total += luas;

    const urutan = KELAS.indexOf(kelasLuas(luas));

    if (urutan >= 0) hitung[urutan] += 1;
  });

  const judul = kecamatanAktif === ''
    ? 'Seluruh Kabupaten Sumba Timur'
    : `Kecamatan ${kecamatanAktif}`;

  const perKelas = KELAS.map(
    (k, i) => `${k.nama} ${hitung[i]}`
  ).join(', ');

  document.getElementById('ringkasan').textContent =
    `${judul}: ${jumlah} desa, total luas ${fmt.format(total)} ha. ` +
    `Per kelas: ${perKelas}.`;
}

function pilihKecamatan(nama) {
  kecamatanAktif = nama;

  desaLayer.setStyle(gayaDesa);

  if (nama === '') {
    map.fitBounds(kecamatanLayer.getBounds(), {
      padding: [20, 20]
    });
  } else {
    kecamatanLayer.eachLayer((layer) => {
      if (
        layer.feature.properties[KONFIG.kolomKecamatan] === nama
      ) {
        map.fitBounds(layer.getBounds(), {
          padding: [20, 20]
        });
      }
    });
  }

  perbaruiRingkasan();
}

function isiPilihanKecamatan() {
  const pilih = document.getElementById('pilihKecamatan');
  const daftar = [];

  kecamatanLayer.eachLayer((layer) => {
    daftar.push(
      layer.feature.properties[KONFIG.kolomKecamatan]
    );
  });

  daftar.sort((a, b) => a.localeCompare(b, 'id'));

  daftar.forEach((nama) => {
    const opsi = document.createElement('option');
    opsi.value = nama;
    opsi.textContent = nama;
    pilih.appendChild(opsi);
  });

  pilih.addEventListener('change', () => {
    pilihKecamatan(pilih.value);
  });
}

async function mulai() {
  try {
    const [dataKec, dataDesa] = await Promise.all([
      ambilGeoJSON(KONFIG.fileKecamatan),
      ambilGeoJSON(KONFIG.fileDesa),
    ]);

    periksaData(dataKec, 'Kecamatan', [
      KONFIG.kolomKecamatan
    ]);

    periksaData(dataDesa, 'Desa', [
      KONFIG.kolomDesa,
      KONFIG.kolomKecamatan,
      KONFIG.kolomLuas
    ]);

    desaLayer = L.geoJSON(dataDesa, {
      style: gayaDesa,
      onEachFeature: padaSetiapDesa,
    });

    kecamatanLayer = L.geoJSON(dataKec, {
      style: GAYA_KECAMATAN,
      onEachFeature: padaSetiapKecamatan,
      interactive: false, // batas kecamatan tidak menangkap klik
    });

    periksaKoordinat(desaLayer, 'Desa');
    periksaKoordinat(kecamatanLayer, 'Kecamatan');

    desaLayer.addTo(map);
    kecamatanLayer.addTo(map);

    map.fitBounds(kecamatanLayer.getBounds(), {
      padding: [20, 20]
    });

    map.attributionControl.addAttribution(KONFIG.sumberData);

    buatLegenda();
    buatKontrolLayer();
    isiPilihanKecamatan();
    perbaruiRingkasan();

  } catch (err) {
    tampilkanGalat(err);
  }
}


mulai(); 
