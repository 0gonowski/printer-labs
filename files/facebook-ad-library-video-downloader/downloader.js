/*
 * The Ad Library video downloader (facebook-ad-library-video-downloader.html, and its versions in other languages).
 * The visitor pastes the source code of a Meta Ad Library page, or drops the saved page; this script finds the ads in
 * it, shows their videos and images and saves the ones they choose.
 *
 * A page copied while logged in to Facebook also holds data about the account. So the text is taken from the paste
 * event or the file itself and never becomes part of this page; only the ads read from it outlive the reading, and the
 * page's Content-Security-Policy lets it connect to nothing but Facebook's media servers, which send the pictures and
 * videos. core.js beside this file is AdPluck's own: it reads an ad the way the extension does and names the files.
 */
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const lang = document.documentElement.lang;
  const MAX_BYTES = 60 * 1024 * 1024; // a saved page has 1 or 2 MB; anything this large is another file
  const FEW = 4; // files an ad shows at first when there are several ads

  const WORDS = {
    en: {
      found: (videos, images, ads) => `Found ${[videos && `${videos} video${videos > 1 ? 's' : ''}`, images && `${images} image${images > 1 ? 's' : ''}`].filter(Boolean).join(' and ')}`
        + (ads > 1 ? ` in ${ads} ads` : ' in this ad'),
      others: n => (n > 1 ? `Show the ${n} other ads in this code` : 'Show the other ad in this code'),
      all: n => `Show all ${n} files of this ad`,
      id: 'Library ID', since: date => `started running on ${date}`,
      video: 'Video', image: 'Image', of: (n, count) => `${n} of ${count}`,
      saveHd: 'Save HD', saveSd: 'Smaller (SD)', saveVideo: 'Save video', saveImage: 'Save image', open: 'Open in a tab',
      saving: percent => (percent ? `Saving, ${percent}%` : 'Saving…'), saved: name => `Saved as ${name}. Look in your downloads folder.`,
      blocked: 'The file did not load here. The usual cause is a tracking blocker or a lost connection. Choose “Open in a tab”, then right-click the video or image and save it.',
      refused: 'Facebook’s server did not hand over this file. Open the ad again and copy its code anew.',
      versions: 'This ad has several versions, and the library shows one at a time. The files of all of them are here.',
      openAd: 'Open the ad', openLibrary: 'Open the Ad Library page',
      empty: 'Nothing was pasted. In the code tab press [[all]], then [[copy]], and paste here again.',
      link: 'That is the ad’s link.', number: 'That is an ad’s library ID.',
      next: 'Open the ad, press [[code]] there, copy everything with [[all]] and [[copy]], then paste it here.',
      privately: 'Logged in to Facebook? Right-click the button and open the ad in a private window, so that the code has nothing about your account in it.',
      library: 'That is a link to a search in the Ad Library. Open it and press [[code]] there: this tool shows the first 30 or so ads of the search. For one ad, use its own link.',
      other: 'That link is not from the Ad Library. This tool reads ads from facebook.com/ads/library only.',
      text: 'That is text, not the page’s code. On the ad’s page press [[code]] first; in the tab that opens, press [[all]], then [[copy]].',
      check: 'That is Facebook checking your browser, not the ad’s code. Open the ad itself in that window, wait until you see it, and press [[code]] there.',
      cut: 'Only part of the code was copied. In the code tab press [[all]] to select all of it, then [[copy]], and paste it here again.',
      own: 'That is the code of this page. Press [[code]] on the ad’s page instead.',
      gone: id => `The library has no ad with the ID ${id}. The ad has probably ended, or its link is incomplete.`,
      none: 'There is no ad in this code. Open the ad by its own link, wait until you see it, then press [[code]].',
      bare: 'The ad in this code has no video or image. Some ads are only text, Facebook hides the content of ads it has removed, and it hides age-restricted ads, such as some for alcohol or gambling, from people who are not logged in.',
      single: 'That file is a “single file” copy (.mhtml), which leaves the video’s address out. Save the page again as “Webpage, Complete” or “HTML only”.',
      expired: 'This code is several days old, and Facebook’s addresses in it no longer work. Open the ad again and copy its code anew.',
      file: 'There is no page code in this file. Choose the page you saved, a file ending in .html.',
      large: 'This file is too large to be a saved Ad Library page. Choose the file ending in .html.',
    },
    'pt-BR': {
      found: (videos, images, ads) => `Encontramos ${[videos && `${videos} vídeo${videos > 1 ? 's' : ''}`, images && `${images} ${images > 1 ? 'imagens' : 'imagem'}`].filter(Boolean).join(' e ')}`
        + (ads > 1 ? ` em ${ads} anúncios` : ' neste anúncio'),
      others: n => (n > 1 ? `Mostrar os outros ${n} anúncios deste código` : 'Mostrar o outro anúncio deste código'),
      all: n => `Mostrar os ${n} arquivos deste anúncio`,
      id: 'Identificação da biblioteca', since: date => `veiculação iniciada em ${date}`,
      video: 'Vídeo', image: 'Imagem', of: (n, count) => `${n} de ${count}`,
      saveHd: 'Salvar em HD', saveSd: 'Menor (SD)', saveVideo: 'Salvar vídeo', saveImage: 'Salvar imagem', open: 'Abrir em outra aba',
      saving: percent => (percent ? `Salvando, ${percent}%` : 'Salvando…'), saved: name => `Salvo como ${name}. Procure na pasta de downloads.`,
      blocked: 'O arquivo não carregou aqui. Em geral, a causa é um bloqueador de rastreadores ou uma falha na conexão. Escolha “Abrir em outra aba”, clique com o botão direito no vídeo ou na imagem e salve.',
      refused: 'O servidor do Facebook não entregou este arquivo. Abra o anúncio de novo e copie o código outra vez.',
      versions: 'Este anúncio tem várias versões, e a biblioteca mostra uma por vez. Aqui estão os arquivos de todas.',
      openAd: 'Abrir o anúncio', openLibrary: 'Abrir a página da biblioteca',
      empty: 'Nada foi colado. Na aba do código, aperte [[all]] e depois [[copy]], e cole aqui de novo.',
      link: 'Esse é o link do anúncio.', number: 'Essa é a identificação de um anúncio na biblioteca.',
      next: 'Abra o anúncio, aperte [[code]] na página que abrir, copie tudo com [[all]] e [[copy]] e cole aqui.',
      privately: 'Está logado no Facebook? Clique com o botão direito no botão e abra o anúncio em uma janela anônima, para o código não trazer nada da sua conta.',
      library: 'Esse é o link de uma pesquisa na biblioteca. Abra a pesquisa e aperte [[code]] na página que abrir: a ferramenta mostra os cerca de 30 primeiros anúncios. Para um anúncio só, use o link dele.',
      other: 'Esse link não é da Biblioteca de Anúncios. Esta ferramenta só lê anúncios de facebook.com/ads/library.',
      text: 'Isso é texto, não o código da página. Na página do anúncio, aperte [[code]] primeiro; na aba que abrir, aperte [[all]] e depois [[copy]].',
      check: 'Isso é o Facebook verificando o seu navegador, não o código do anúncio. Abra o próprio anúncio nessa janela, espere ele aparecer e aperte [[code]] ali.',
      cut: 'Só uma parte do código foi copiada. Na aba do código, aperte [[all]] para selecionar tudo, depois [[copy]], e cole aqui de novo.',
      own: 'Esse é o código desta página. Aperte [[code]] na página do anúncio.',
      gone: id => `A biblioteca não tem nenhum anúncio com a identificação ${id}. Ele deve ter sido encerrado, ou o link está incompleto.`,
      none: 'Não há nenhum anúncio neste código. Abra o anúncio pelo link dele, espere ele aparecer e aperte [[code]].',
      bare: 'O anúncio deste código não tem vídeo nem imagem. Alguns anúncios são só texto, o Facebook esconde o conteúdo dos que removeu e esconde os que têm restrição de idade, como alguns de bebidas alcoólicas ou apostas, de quem não está logado.',
      single: 'Esse arquivo é uma cópia em “arquivo único” (.mhtml), que deixa o endereço do vídeo de fora. Salve a página de novo como “Página da Web, completa” ou “somente HTML”.',
      expired: 'Este código tem vários dias, e os endereços do Facebook que estão nele não funcionam mais. Abra o anúncio de novo e copie o código outra vez.',
      file: 'Não há código de página neste arquivo. Escolha a página que você salvou, um arquivo que termina em .html.',
      large: 'Este arquivo é grande demais para ser uma página salva da biblioteca. Escolha o arquivo que termina em .html.',
    },
    es: {
      found: (videos, images, ads) => `Encontramos ${[videos && `${videos} video${videos > 1 ? 's' : ''}`, images && `${images} ${images > 1 ? 'imágenes' : 'imagen'}`].filter(Boolean).join(' y ')}`
        + (ads > 1 ? ` en ${ads} anuncios` : ' en este anuncio'),
      others: n => (n > 1 ? `Mostrar los otros ${n} anuncios de este código` : 'Mostrar el otro anuncio de este código'),
      all: n => `Mostrar los ${n} archivos de este anuncio`,
      id: 'Identificador de la biblioteca', since: date => `en circulación desde el ${date}`,
      video: 'Video', image: 'Imagen', of: (n, count) => `${n} de ${count}`,
      saveHd: 'Guardar en HD', saveSd: 'Más liviano (SD)', saveVideo: 'Guardar video', saveImage: 'Guardar imagen', open: 'Abrir en otra pestaña',
      saving: percent => (percent ? `Guardando, ${percent} %` : 'Guardando…'), saved: name => `Guardado como ${name}. Búscalo en la carpeta de descargas.`,
      blocked: 'El archivo no se cargó aquí. La causa suele ser un bloqueador de rastreadores o una falla de conexión. Elige “Abrir en otra pestaña”, haz clic derecho sobre el video o la imagen y guárdalo.',
      refused: 'El servidor de Facebook no entregó este archivo. Abre el anuncio otra vez y copia su código de nuevo.',
      versions: 'Este anuncio tiene varias versiones y la biblioteca muestra una a la vez. Aquí están los archivos de todas.',
      openAd: 'Abrir el anuncio', openLibrary: 'Abrir la página de la biblioteca',
      empty: 'No se pegó nada. En la pestaña del código presiona [[all]], luego [[copy]], y vuelve a pegar aquí.',
      link: 'Ese es el enlace del anuncio.', number: 'Ese es el identificador de un anuncio en la biblioteca.',
      next: 'Abre el anuncio, presiona [[code]] en la página que se abre, copia todo con [[all]] y [[copy]] y pégalo aquí.',
      privately: '¿Tienes la sesión iniciada en Facebook? Haz clic derecho en el botón y abre el anuncio en una ventana de incógnito, para que el código no traiga nada de tu cuenta.',
      library: 'Ese es el enlace de una búsqueda en la biblioteca. Ábrelo y presiona [[code]] ahí: la herramienta muestra los primeros 30 anuncios, más o menos. Para un solo anuncio, usa su propio enlace.',
      other: 'Ese enlace no es de la Biblioteca de Anuncios. Esta herramienta solo lee anuncios de facebook.com/ads/library.',
      text: 'Eso es texto, no el código de la página. En la página del anuncio presiona primero [[code]]; en la pestaña que se abre, presiona [[all]] y luego [[copy]].',
      check: 'Es Facebook verificando tu navegador, no el código del anuncio. Abre el anuncio en esa misma ventana, espera a que aparezca y presiona [[code]] ahí.',
      cut: 'Solo se copió una parte del código. En la pestaña del código presiona [[all]] para seleccionar todo, luego [[copy]], y pégalo aquí otra vez.',
      own: 'Ese es el código de esta página. Presiona [[code]] en la página del anuncio.',
      gone: id => `La biblioteca no tiene ningún anuncio con el identificador ${id}. Es probable que haya terminado, o el enlace está incompleto.`,
      none: 'No hay ningún anuncio en este código. Abre el anuncio con su propio enlace, espera a que aparezca y presiona [[code]].',
      bare: 'El anuncio de este código no tiene video ni imagen. Algunos anuncios son solo texto, Facebook oculta el contenido de los que eliminó y oculta los que tienen restricción de edad, como algunos de alcohol o apuestas, a quien no inició sesión.',
      single: 'Ese archivo es una copia en “un solo archivo” (.mhtml), que deja fuera la dirección del video. Guarda la página otra vez como “Página web, completa” o “solo HTML”.',
      expired: 'Este código tiene varios días y las direcciones de Facebook que contiene ya no funcionan. Abre el anuncio otra vez y copia su código de nuevo.',
      file: 'En este archivo no hay código de una página. Elige la página que guardaste, un archivo que termina en .html.',
      large: 'Este archivo es demasiado grande para ser una página guardada de la biblioteca. Elige el archivo que termina en .html.',
    },
    id: {
      found: (videos, images, ads) => `Ditemukan ${[videos && `${videos} video`, images && `${images} gambar`].filter(Boolean).join(' dan ')}`
        + (ads > 1 ? ` di ${ads} iklan` : ' di iklan ini'),
      others: n => `Tampilkan ${n} iklan lain di sumber halaman ini`,
      all: n => `Tampilkan semua ${n} file iklan ini`,
      id: 'ID Galeri', since: date => `tayang sejak ${date}`,
      video: 'Video', image: 'Gambar', of: (n, count) => `${n} dari ${count}`,
      saveHd: 'Simpan HD', saveSd: 'Lebih kecil (SD)', saveVideo: 'Simpan video', saveImage: 'Simpan gambar', open: 'Buka di tab baru',
      saving: percent => (percent ? `Menyimpan, ${percent}%` : 'Menyimpan…'), saved: name => `Tersimpan sebagai ${name}. Lihat di folder Download.`,
      blocked: 'File ini tidak bisa dimuat di sini. Penyebabnya biasanya pemblokir pelacak atau koneksi yang terputus. Pilih “Buka di tab baru”, lalu klik kanan video atau gambarnya dan simpan.',
      refused: 'Server Facebook tidak memberikan file ini. Buka lagi iklannya dan salin ulang sumber halamannya.',
      versions: 'Iklan ini punya beberapa versi, dan Ads Library menampilkannya satu per satu. File dari semua versi ada di sini.',
      openAd: 'Buka iklannya', openLibrary: 'Buka halaman Ads Library',
      empty: 'Tidak ada yang tertempel. Di tab sumber halaman, tekan [[all]], lalu [[copy]], dan tempel lagi di sini.',
      link: 'Itu tautan iklannya.', number: 'Itu ID Galeri sebuah iklan.',
      next: 'Buka iklannya, tekan [[code]] di sana, salin semuanya dengan [[all]] dan [[copy]], lalu tempel di sini.',
      privately: 'Sedang login ke Facebook? Klik kanan tombol di atas dan buka iklannya di jendela Samaran, supaya sumber halamannya tidak memuat data akun Anda.',
      library: 'Itu tautan hasil pencarian di Ads Library. Buka tautannya dan tekan [[code]] di sana: alat ini menampilkan sekitar 30 iklan pertama. Untuk satu iklan saja, pakai tautan iklan itu sendiri.',
      other: 'Tautan itu bukan dari Ads Library. Alat ini hanya membaca iklan dari facebook.com/ads/library.',
      text: 'Itu teks biasa, bukan sumber halaman. Di halaman iklannya, tekan dulu [[code]]. Di tab yang terbuka, tekan [[all]], lalu [[copy]].',
      check: 'Itu halaman pemeriksaan browser dari Facebook, bukan sumber halaman iklannya. Buka iklannya di jendela itu, tunggu sampai tampil, lalu tekan [[code]] di sana.',
      cut: 'Hanya sebagian sumber halaman yang tersalin. Di tab sumber halaman, tekan [[all]] untuk memilih semuanya, lalu [[copy]], dan tempel lagi di sini.',
      own: 'Itu sumber halaman alat ini. Tekan [[code]] di halaman iklannya, bukan di sini.',
      gone: id => `Tidak ada iklan dengan ID ${id} di Ads Library. Kemungkinan iklannya sudah berakhir, atau tautannya tidak lengkap.`,
      none: 'Tidak ada iklan di sumber halaman ini. Buka iklannya lewat tautannya sendiri, tunggu sampai tampil, lalu tekan [[code]].',
      bare: 'Iklan di sumber halaman ini tidak punya video atau gambar. Sebagian iklan memang hanya berisi teks. Facebook juga menyembunyikan isi iklan yang sudah dihapusnya, dan iklan yang dibatasi usia, misalnya sebagian iklan alkohol atau judi, tidak ditampilkan kepada orang yang tidak login.',
      single: 'File itu disimpan sebagai “File Tunggal” (.mhtml), yang tidak memuat alamat videonya. Simpan lagi halamannya sebagai “Halaman Web, Lengkap” atau “Halaman Web, HTML Saja”.',
      expired: 'Sumber halaman ini sudah berumur beberapa hari, dan alamat file Facebook di dalamnya tidak berfungsi lagi. Buka lagi iklannya dan salin ulang sumber halamannya.',
      file: 'Tidak ada sumber halaman di file ini. Pilih halaman yang sudah Anda simpan, yaitu file yang berakhiran .html.',
      large: 'File ini terlalu besar untuk sebuah halaman Ads Library yang disimpan. Pilih file yang berakhiran .html.',
    },
    vi: {
      found: (videos, images, ads) => `Tìm thấy ${[videos && `${videos} video`, images && `${images} ảnh`].filter(Boolean).join(' và ')}`
        + (ads > 1 ? ` trong ${ads} quảng cáo` : ' trong quảng cáo này'),
      others: n => `Hiện ${n} quảng cáo khác trong mã nguồn này`,
      all: n => `Hiện tất cả ${n} tệp của quảng cáo này`,
      id: 'ID thư viện', since: date => `chạy từ ngày ${date.replace(', ', ' năm ')}`,
      video: 'Video', image: 'Ảnh', of: (n, count) => `${n}/${count}`,
      saveHd: 'Lưu bản HD', saveSd: 'Bản nhỏ hơn (SD)', saveVideo: 'Lưu video', saveImage: 'Lưu ảnh', open: 'Mở trong thẻ mới',
      saving: percent => (percent ? `Đang lưu, ${percent}%` : 'Đang lưu…'), saved: name => `Đã lưu với tên ${name}. Hãy xem trong thư mục Tải xuống.`,
      blocked: 'Tệp không tải được ở đây. Nguyên nhân thường là trình chặn theo dõi hoặc mất kết nối. Hãy chọn “Mở trong thẻ mới”, rồi nhấp chuột phải vào video hoặc ảnh để lưu.',
      refused: 'Máy chủ của Facebook không trả về tệp này. Hãy mở lại quảng cáo và sao chép lại mã nguồn.',
      versions: 'Quảng cáo này có nhiều phiên bản, còn thư viện mỗi lần chỉ hiện một phiên bản. Ở đây có tệp của tất cả các phiên bản.',
      openAd: 'Mở quảng cáo', openLibrary: 'Mở trang Thư viện quảng cáo',
      empty: 'Chưa có gì được dán. Trong thẻ mã nguồn, nhấn [[all]] rồi [[copy]], sau đó dán lại vào đây.',
      link: 'Đó là liên kết của quảng cáo.', number: 'Đó là ID thư viện của một quảng cáo.',
      next: 'Hãy mở quảng cáo, nhấn [[code]] tại đó, sao chép tất cả bằng [[all]] và [[copy]], rồi dán vào đây.',
      privately: 'Bạn đang đăng nhập Facebook? Hãy nhấp chuột phải vào nút ở trên và mở quảng cáo trong cửa sổ ẩn danh, để mã nguồn không chứa thông tin tài khoản của bạn.',
      library: 'Đó là liên kết của một lượt tìm kiếm trong Thư viện quảng cáo. Hãy mở liên kết và nhấn [[code]] tại đó: công cụ sẽ hiện khoảng 30 quảng cáo đầu tiên. Nếu chỉ cần một quảng cáo, hãy dùng liên kết của chính quảng cáo đó.',
      other: 'Liên kết đó không thuộc Thư viện quảng cáo. Công cụ này chỉ đọc quảng cáo tại facebook.com/ads/library.',
      text: 'Đó là văn bản thường, không phải mã nguồn trang. Ở trang của quảng cáo, trước tiên hãy nhấn [[code]]. Trong thẻ vừa mở, nhấn [[all]] rồi [[copy]].',
      check: 'Đó là trang Facebook dùng để kiểm tra trình duyệt, không phải mã nguồn của quảng cáo. Hãy mở quảng cáo trong cửa sổ đó, đợi nó hiện ra rồi nhấn [[code]] tại đó.',
      cut: 'Mới sao chép được một phần mã nguồn. Trong thẻ mã nguồn, nhấn [[all]] để chọn hết, rồi nhấn [[copy]] và dán lại vào đây.',
      own: 'Đó là mã nguồn của chính trang này. Hãy nhấn [[code]] ở trang của quảng cáo.',
      gone: id => `Thư viện không có quảng cáo nào mang ID ${id}. Có thể quảng cáo đã kết thúc hoặc liên kết không đầy đủ.`,
      none: 'Không có quảng cáo nào trong mã nguồn này. Hãy mở quảng cáo bằng liên kết của chính nó, đợi nó hiện ra rồi nhấn [[code]].',
      bare: 'Quảng cáo trong mã nguồn này không có video hay ảnh. Một số quảng cáo chỉ có chữ. Facebook cũng ẩn nội dung của những quảng cáo đã bị gỡ, và không cho người chưa đăng nhập xem quảng cáo bị giới hạn độ tuổi, chẳng hạn một số quảng cáo rượu bia hoặc cờ bạc.',
      single: 'Tệp đó được lưu ở dạng “Tệp đơn” (.mhtml), trong đó không có địa chỉ của video. Hãy lưu lại trang ở dạng “Trang web, toàn bộ” hoặc “Trang web, chỉ HTML”.',
      expired: 'Mã nguồn này được sao chép từ mấy ngày trước, nên các địa chỉ của Facebook trong đó không còn hoạt động. Hãy mở lại quảng cáo và sao chép lại mã nguồn.',
      file: 'Tệp này không chứa mã nguồn trang. Hãy chọn trang bạn đã lưu, tức là tệp có đuôi .html.',
      large: 'Tệp này quá lớn so với một trang Thư viện quảng cáo đã lưu. Hãy chọn tệp có đuôi .html.',
    },
    tr: {
      found: (videos, images, ads) => `${ads > 1 ? `${ads} reklamda` : 'Bu reklamda'} ${[videos && `${videos} video`, images && `${images} görsel`].filter(Boolean).join(' ve ')} bulundu`,
      others: n => (n > 1 ? `Bu kaynaktaki diğer ${n} reklamı göster` : 'Bu kaynaktaki diğer reklamı göster'),
      all: n => `Bu reklamın ${n} dosyasının tümünü göster`,
      id: 'Kütüphane Kodu', since: date => `${date} tarihinden beri yayında`,
      video: 'Video', image: 'Görsel', of: (n, count) => `${n}/${count}`,
      saveHd: 'HD kaydet', saveSd: 'Daha küçük (SD)', saveVideo: 'Videoyu kaydet', saveImage: 'Görseli kaydet', open: 'Yeni sekmede aç',
      saving: percent => (percent ? `Kaydediliyor, %${percent}` : 'Kaydediliyor…'), saved: name => `${name} adıyla kaydedildi. İndirilenler klasörüne bakın.`,
      blocked: 'Dosya burada yüklenemedi. Bunun nedeni genellikle bir izleme engelleyici veya internet bağlantısının kopmasıdır. “Yeni sekmede aç”a tıklayın, sonra videoya veya görsele sağ tıklayıp kaydedin.',
      refused: 'Facebook’un sunucusu bu dosyayı vermedi. Reklamı yeniden açın ve kaynağını tekrar kopyalayın.',
      versions: 'Bu reklamın birden fazla versiyonu var, kütüphane bunları tek tek gösterir. Burada hepsinin dosyaları bulunur.',
      openAd: 'Reklamı aç', openLibrary: 'Reklam Kütüphanesi sayfasını aç',
      empty: 'Hiçbir şey yapıştırılmadı. Kaynak sekmesinde önce [[all]], sonra [[copy]] tuşlarına basın ve buraya yeniden yapıştırın.',
      link: 'Bu, reklamın bağlantısı.', number: 'Bu, bir reklamın kütüphane kodu.',
      next: 'Reklamı açın ve orada [[code]] tuşlarına basın. Açılan sekmede [[all]] ve [[copy]] ile tümünü kopyalayıp buraya yapıştırın.',
      privately: 'Facebook’ta oturumunuz açık mı? Düğmeye sağ tıklayın ve reklamı gizli pencerede açın. Böylece kaynakta hesabınızla ilgili bir şey bulunmaz.',
      library: 'Bu, Reklam Kütüphanesi’ndeki bir aramanın bağlantısı. Aramayı açın ve orada [[code]] tuşlarına basın: bu araç aramanın ilk 30 kadar reklamını gösterir. Tek bir reklam için o reklamın kendi bağlantısını kullanın.',
      other: 'Bu bağlantı Reklam Kütüphanesi’nden değil. Bu araç yalnızca facebook.com/ads/library adresindeki reklamları okur.',
      text: 'Bu, düz bir metin; sayfa kaynağı değil. Reklamın sayfasında önce [[code]] tuşlarına basın. Açılan sekmede önce [[all]], sonra [[copy]] tuşlarına basın.',
      check: 'Bu, Facebook’un tarayıcı kontrolü, reklamın kaynağı değil. Reklamı, kaynağı kopyaladığınız pencerede açın, görünmesini bekleyin ve orada [[code]] tuşlarına basın.',
      cut: 'Kaynağın yalnızca bir bölümü kopyalanmış. Kaynak sekmesinde tümünü seçmek için [[all]], sonra [[copy]] tuşlarına basın ve buraya yeniden yapıştırın.',
      own: 'Bu, reklamın değil, bu aracın bulunduğu sayfanın kaynağı. [[code]] tuşlarına reklamın sayfasında basın.',
      gone: id => `Kütüphanede ${id} kodlu bir reklam yok. Reklam büyük olasılıkla sona ermiştir veya bağlantısı eksiktir.`,
      none: 'Bu kaynakta reklam yok. Reklamı kendi bağlantısından açın, görünmesini bekleyin, sonra [[code]] tuşlarına basın.',
      bare: 'Bu kaynaktaki reklamda video veya görsel yok. Bazı reklamlar yalnızca metinden oluşur. Facebook, kaldırdığı reklamların içeriğini gizler. Yaş sınırı olan reklamları da, örneğin bazı alkol ve bahis reklamlarını, giriş yapmamış kişilere göstermez.',
      single: 'Bu dosya “Tek Dosya” (.mhtml) olarak kaydedilmiş, içinde videonun adresi yok. Sayfayı “Web Sayfası, Tamamı” veya “Web sayfası, Sadece HTML” olarak yeniden kaydedin.',
      expired: 'Bu kaynak birkaç gün önce kopyalanmış ve içindeki Facebook adresleri artık çalışmıyor. Reklamı yeniden açın ve kaynağını tekrar kopyalayın.',
      file: 'Bu dosyada sayfa kaynağı yok. Kaydettiğiniz sayfayı, yani .html ile biten dosyayı seçin.',
      large: 'Bu dosya, kaydedilmiş bir Reklam Kütüphanesi sayfası için fazla büyük. .html ile biten dosyayı seçin.',
    },
    fr: {
      found: (videos, images, ads) => `${[videos && `${videos} vidéo${videos > 1 ? 's' : ''}`, images && `${images} image${images > 1 ? 's' : ''}`].filter(Boolean).join(' et ')} trouvée${videos + images > 1 ? 's' : ''}`
        + (ads > 1 ? ` dans ${ads} pubs` : ' dans cette pub'),
      others: n => (n > 1 ? `Afficher les ${n} autres pubs de ce code source` : 'Afficher l’autre pub de ce code source'),
      all: n => `Afficher les ${n} fichiers de cette pub`,
      id: 'ID dans la bibliothèque', since: date => `diffusée depuis le ${date.replace(/^1 /, '1er ')}`,
      video: 'Vidéo', image: 'Image', of: (n, count) => `${n} sur ${count}`,
      saveHd: 'Enregistrer en HD', saveSd: 'Plus légère (SD)', saveVideo: 'Enregistrer la vidéo', saveImage: 'Enregistrer l’image', open: 'Ouvrir dans un nouvel onglet',
      saving: percent => (percent ? `Enregistrement\u00a0: ${percent}\u00a0%` : 'Enregistrement…'), saved: name => `Enregistré sous le nom ${name}. Regardez dans votre dossier Téléchargements.`,
      blocked: 'Le fichier ne s’est pas chargé ici. La cause est en général un bloqueur de traceurs ou une connexion coupée. Choisissez «\u00a0Ouvrir dans un nouvel onglet\u00a0», puis faites un clic droit sur la vidéo ou l’image et enregistrez-la.',
      refused: 'Le serveur de Facebook n’a pas fourni ce fichier. Rouvrez la pub et copiez à nouveau son code source.',
      versions: 'Cette pub a plusieurs versions, et la bibliothèque n’en montre qu’une à la fois. Les fichiers de toutes les versions sont ici.',
      openAd: 'Ouvrir la pub', openLibrary: 'Ouvrir la page de la bibliothèque',
      empty: 'Rien n’a été collé. Dans l’onglet du code source, appuyez sur [[all]], puis sur [[copy]], et collez à nouveau ici.',
      link: 'C’est le lien de la pub.', number: 'C’est l’ID d’une pub dans la bibliothèque.',
      next: 'Ouvrez la pub, appuyez sur [[code]] sur sa page, copiez tout avec [[all]] et [[copy]], puis collez ici.',
      privately: 'Vous êtes connecté à Facebook\u00a0? Faites un clic droit sur le bouton et ouvrez la pub dans une fenêtre de navigation privée, pour que le code source ne contienne rien sur votre compte.',
      library: 'C’est le lien d’une recherche dans la bibliothèque publicitaire. Ouvrez-le et, sur la page qui s’affiche, appuyez sur [[code]]\u00a0: l’outil affiche les 30 premières pubs environ. Pour une seule pub, utilisez son propre lien.',
      other: 'Ce lien ne vient pas de la bibliothèque publicitaire. L’outil ne lit que les pubs de facebook.com/ads/library.',
      text: 'C’est du texte, pas le code source de la page. Sur la page de la pub, appuyez d’abord sur [[code]]. Dans l’onglet qui s’ouvre, appuyez sur [[all]], puis sur [[copy]].',
      check: 'Ce code est celui de la page où Facebook vérifie votre navigateur, pas celui de la pub. Retournez dans la fenêtre où vous l’avez copié, ouvrez-y la pub, attendez qu’elle s’affiche, puis appuyez sur [[code]].',
      cut: 'Seule une partie du code a été copiée. Dans l’onglet du code source, appuyez sur [[all]] pour tout sélectionner, puis sur [[copy]], et collez à nouveau ici.',
      own: 'C’est le code source de la page de cet outil. Il faut appuyer sur [[code]] sur la page de la pub.',
      gone: id => `La bibliothèque n’a aucune pub avec l’ID ${id}. La pub est sans doute terminée, ou son lien est incomplet.`,
      none: 'Il n’y a pas de pub dans ce code source. Ouvrez la pub à partir de son propre lien, attendez qu’elle s’affiche, puis appuyez sur [[code]].',
      bare: 'La pub de ce code source n’a ni vidéo ni image. Certaines pubs ne contiennent que du texte. Facebook masque aussi le contenu des pubs qu’il a retirées et, pour les personnes non connectées, celui des pubs soumises à une limite d’âge, dont certaines pour l’alcool ou les jeux d’argent.',
      single: 'Ce fichier est une copie «\u00a0un seul fichier\u00a0» (.mhtml), qui ne contient pas l’adresse de la vidéo. Enregistrez à nouveau la page en choisissant «\u00a0Page Web, complète\u00a0» ou «\u00a0Page Web, HTML uniquement\u00a0».',
      expired: 'Ce code source date de plusieurs jours, et les adresses de Facebook qu’il contient ne fonctionnent plus. Rouvrez la pub et copiez à nouveau son code source.',
      file: 'Ce fichier ne contient pas de code source. Choisissez la page que vous avez enregistrée, un fichier qui se termine par .html.',
      large: 'Ce fichier est trop gros pour une page enregistrée de la bibliothèque publicitaire. Choisissez le fichier qui se termine par .html.',
    },
  };
  const words = WORDS[lang] || WORDS.en;

  // ---------- reading the code ----------

  const parsed = json => { try { return JSON.parse(json); } catch { return null; } };

  // Only Facebook's own media servers: whatever was pasted, the page asks nobody else for a file.
  const isMedia = url => { try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.endsWith('.fbcdn.net'); } catch { return false; } };

  // Facebook signs each address until a moment written in it as a hexadecimal number of seconds ("oe").
  const isExpired = url => { const until = parseInt(new URL(url).searchParams.get('oe'), 16); return until * 1000 < Date.now(); };

  // The page's ads are objects with "ad_archive_id" and "snapshot" somewhere in the JSON of its <script> elements.
  function collect(node, out, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 40) return;
    if (node.ad_archive_id && node.snapshot && typeof node.snapshot === 'object') { out.push(node); return; }
    for (const key in node) collect(node[key], out, depth + 1);
  }

  function rawAds(text) {
    const out = [];
    for (let from = 0; ;) {
      const start = text.indexOf('<script', from);
      if (start < 0) return out;
      const end = text.indexOf('</script>', start);
      if (end < 0) return out;
      const script = text.slice(start, end);
      if (script.includes('"ad_archive_id"')) collect(parsed(script.slice(script.indexOf('>') + 1)), out);
      from = end;
    }
  }

  // An ad as AdPluck reads it, with its files' addresses checked, plus the small version of each video, which AdPluck
  // leaves out. Some videos have no larger version, and Meta then names the same file as both.
  function adOf(raw) {
    const { cards, videos, extra_videos: extra } = raw.snapshot;
    const small = new Map([].concat(cards || [], videos || [], extra || []).filter(Boolean).map(c => [c.video_hd_url, c.video_sd_url]));
    const ad = self.AP.normalizeAd(raw);
    const smaller = url => (isMedia(small.get(url)) && new URL(small.get(url)).pathname !== new URL(url).pathname ? small.get(url) : '');
    ad.media = ad.media.filter(m => isMedia(m.url)).map(m => ({ ...m, thumb: isMedia(m.thumb) ? m.thumb : '', sd: smaller(m.url) }));
    ad.media.forEach((m, i) => { m.name = self.AP.mediaFiles(ad)[i].filename; });
    return ad;
  }

  // What was pasted or dropped: { ads, others }, or the name of the problem with what its message needs.
  function understand(text) {
    if (!text.trim()) return { problem: 'empty' };
    if (/^(From: <Saved by|MIME-Version: 1\.0)/m.test(text.slice(0, 2000))) return { problem: 'single' };
    if (!/<(!doctype|html|head|body|script|link|meta|div)\b|<\/script>|"__bbox"/i.test(text)) return withoutCode(text.trim());
    if (text.includes('id="found-ads"')) return { problem: 'own' };
    const ads = new Map();
    for (const raw of rawAds(text)) {
      const ad = adOf(raw);
      if (!ads.has(ad.id) || !ads.get(ad.id).media.length) ads.set(ad.id, ad);
    }
    // The page of an ad's link names that ad, and can hold others: the advertiser's or, when the ad is gone, anyone's.
    const linked = (text.match(/"deeplinkAdID":"?(\d+)/) || [])[1];
    if (!ads.size || (linked && !ads.has(linked))) {
      if (text.includes('/__rd_verify')) return { problem: 'check' };
      if (!/^\s*<[!h]/i.test(text) || !/<\/html>\s*$/i.test(text)) return { problem: 'cut' };
      return { problem: linked && text.includes('"deeplink_ad_archive":null') ? 'gone' : 'none', id: linked };
    }
    const all = [...ads.values()].filter(ad => ad.media.length);
    const chosen = linked ? all.filter(ad => ad.id === linked) : all;
    if (!chosen.length) return { problem: 'bare' };
    if (chosen.every(ad => ad.media.every(m => isExpired(m.url)))) return { problem: 'expired' };
    return { ads: chosen, others: all.filter(ad => !chosen.includes(ad)) };
  }

  // Text that is not a page's code: most often the ad's link, alone or in a message, its library ID, or the words of
  // the page. Where it names an ad, the answer can open that ad.
  function withoutCode(text) {
    const url = parsedUrl(text.replace(/^view-source:/, '')) || parsedUrl((text.match(/https?:\/\/[^\s"<>]*facebook\.com\/ads\/library\/[^\s"<>]*/) || [''])[0]);
    const id = (text.match(url ? /[?&]id=(\d{5,})/ : /(?:^|\D)(\d{14,18})(?!\d)/) || [])[1];
    const href = id && 'https://www.facebook.com/ads/library/?id=' + id;
    if (!url) return { problem: /^\D{0,20}\d+$/.test(text) && id ? 'number' : 'text', href, id, text };
    if (!/(^|\.)facebook\.com$/.test(url.hostname) || !url.pathname.startsWith('/ads/library')) return { problem: 'other' };
    return id ? { problem: 'link', href, id, text } : { problem: 'library', href: url.href, text };
  }

  function parsedUrl(text) {
    if (/\s/.test(text)) return null;
    try { return new URL(/^https?:\/\//.test(text) ? text : /^([a-z-]+\.)?facebook\.com\//.test(text) ? 'https://' + text : ''); } catch { return null; }
  }

  // ---------- showing the ads ----------

  function element(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) if (value !== undefined && value !== '') node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  // Saves a file under a name of its own: the browser fetches it from Facebook's server and hands it to the visitor.
  // `note`, under the buttons, says how it ended, and the page's status line says it to a screen reader. The button keeps
  // the focus, so it is not disabled, only deaf until the file is there.
  async function save(button, note, url, name) {
    if (button.hasAttribute('aria-disabled')) return;
    const text = button.firstChild, label = text.data;
    const tell = message => { $('status').textContent = message; };
    let problem = 'blocked';
    button.setAttribute('aria-disabled', 'true');
    text.data = words.saving(0);
    tell(text.data);
    note.hidden = true;
    try {
      const response = await fetch(url, { credentials: 'omit' });
      if (!response.ok) { problem = 'refused'; throw new Error(response.status); }
      const size = Number(response.headers.get('content-length'));
      const parts = [];
      let done = 0;
      for (const reader = response.body.getReader(); ;) {
        const part = await reader.read();
        if (part.done) break;
        parts.push(part.value);
        done += part.value.length;
        if (size) text.data = words.saving(Math.min(99, Math.floor(done / size * 100)));
      }
      const href = URL.createObjectURL(new Blob(parts, { type: response.headers.get('content-type') || '' }));
      const link = element('a', { href, download: name });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 60000);
      report(note, words.saved(name), true);
    } catch {
      report(note, words[isExpired(url) ? 'expired' : problem]);
    }
    tell(note.textContent);
    text.data = label;
    button.removeAttribute('aria-disabled');
  }

  function report(note, text, good = false) {
    note.textContent = text;
    note.className = good ? 'got-note got-saved' : 'got-note';
    note.hidden = false;
  }

  // Previews load when they come near the screen, so a page of thirty ads does not fetch them all at once.
  const nearby = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      nearby.unobserve(target);
      if (target.dataset.poster) target.poster = target.dataset.poster;
      if (target.dataset.src) target.src = target.dataset.src;
    }
  }, { rootMargin: '400px' });

  function fileCard(ad, m, i, alone) {
    const kind = m.type === 'video' ? words.video : words.image;
    const title = ad.media.length > 1 ? `${kind}, ${words.of(i + 1, ad.media.length)}` : kind;
    const size = element('span', { class: 'got-size' });
    const note = element('p', { class: 'got-note', hidden: 'hidden' });
    const measured = (quality, width, height) => {
      size.textContent = `${quality}${width} × ${height}`;
      view.style.setProperty('--shape', width / height);
    };
    let preview;
    if (m.type === 'video') {
      preview = element('video', { controls: 'controls', playsinline: 'playsinline', preload: 'metadata', 'data-src': m.url, 'data-poster': m.thumb, 'aria-label': `${title}, ${ad.advertiser}` });
      preview.addEventListener('loadedmetadata', () => measured(m.sd ? 'HD, ' : '', preview.videoWidth, preview.videoHeight));
    } else {
      // The library's small picture is enough for a list of ads; a single ad shows the original and its size.
      preview = element('img', { alt: `${title}, ${ad.advertiser}`, 'data-src': alone ? m.url : m.thumb || m.url });
      if (alone) preview.addEventListener('load', () => measured('', preview.naturalWidth, preview.naturalHeight));
    }
    preview.addEventListener('error', () => { if (preview.src) report(note, isExpired(m.url) ? words.expired : words.blocked); });
    const view = element('div', { class: 'got-view' }, preview);
    nearby.observe(preview);
    const button = (text, url, name, main) => {
      const node = element('button', { type: 'button', class: main ? 'mini mini-main' : 'mini' }, text, element('span', { class: 'vh' }, `: ${title}, ${ad.advertiser}`));
      node.addEventListener('click', () => save(node, note, url, name));
      return node;
    };
    const buttons = m.type === 'image' ? [button(words.saveImage, m.url, m.name, true)]
      : m.sd ? [button(words.saveHd, m.url, m.name, true), button(words.saveSd, m.sd, m.name.replace(/(\.\w+)$/, '_SD$1'))]
        : [button(words.saveVideo, m.url, m.name, true)];
    return element('li', { class: 'got-file' }, view,
      element('div', { class: 'got-text' }, element('p', { class: 'got-title' }, title, size), element('div', { class: 'got-buttons' }, ...buttons),
        element('a', { class: 'got-open', href: m.url, target: '_blank', rel: 'noopener noreferrer' }, words.open), note));
  }

  // The first day of an ad that is still running, as the library shows it.
  const days = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'America/Los_Angeles' });
  function since({ active, start }) {
    const date = new Date(start * 1000);
    return active && start && !isNaN(date) ? words.since(days.format(date)) : '';
  }

  function adCard(ad, alone) {
    const list = element('ul', { class: ad.media.length === 1 ? 'got-files got-one' : 'got-files' });
    const shown = alone ? ad.media.length : FEW;
    list.append(...ad.media.slice(0, shown).map((m, i) => fileCard(ad, m, i, alone)));
    const card = element('article', { class: 'got-ad' },
      element('header', {}, element('h3', {}, ad.advertiser || `${words.id} ${ad.id}`),
        element('p', {}, [`${words.id} ${ad.id}`, since(ad)].filter(Boolean).join(', ')),
        ad.versions > 1 && ad.media.length > 1 ? element('p', {}, words.versions) : ''), list);
    if (ad.media.length > shown) card.append(more(words.all(ad.media.length), list, () => ad.media.slice(shown).map((m, i) => fileCard(ad, m, i + shown, alone))));
    return card;
  }

  // A button that puts the elements it names after the last one of `list` and gives way to them.
  function more(text, list, make) {
    const button = element('button', { type: 'button', class: 'mini got-more' }, text);
    button.addEventListener('click', () => {
      const added = make();
      list.append(...added);
      button.remove();
      added[0].tabIndex = -1;
      added[0].focus({ preventScroll: true }); // for the keyboard, which would start again from the top of the page
    });
    return button;
  }

  function show({ ads, others }) {
    const count = type => ads.reduce((sum, ad) => sum + ad.media.filter(m => m.type === type).length, 0);
    $('found-h').textContent = words.found(count('video'), count('image'), ads.length);
    const alone = ads.length === 1;
    $('found-ads').replaceChildren(...ads.map(ad => adCard(ad, alone)));
    if (others.length) $('found-ads').append(more(words.others(others.length), $('found-ads'), () => others.map(ad => adCard(ad, false))));
    $('grab').hidden = true;
    $('found').hidden = false;
    $('found-h').focus({ preventScroll: true });
    $('found').scrollIntoView();
  }

  // ---------- the box ----------

  const mac = /^Mac/.test(navigator.platform), firefox = /\bFirefox\//.test(navigator.userAgent);
  const KEYS = mac ? { code: ['Option', 'Command', 'U'], all: ['Command', 'A'], copy: ['Command', 'C'], paste: ['Command', 'V'], save: ['Command', 'S'], private: ['Shift', 'Command', firefox ? 'P' : 'N'] }
    : { code: ['Ctrl', 'U'], all: ['Ctrl', 'A'], copy: ['Ctrl', 'C'], paste: ['Ctrl', 'V'], save: ['Ctrl', 'S'], private: ['Ctrl', 'Shift', firefox ? 'P' : 'N'] };
  const keys = name => element('span', { class: 'keys' }, ...KEYS[name].flatMap((key, i) => (i ? ['+', element('kbd', {}, key)] : [element('kbd', {}, key)])));

  // A message's text, with [[name]] shown as the keys of this computer.
  const withKeys = text => text.split(/\[\[(\w+)\]\]/).map((part, i) => (i % 2 ? keys(part) : part));

  function say({ problem, href, id }) {
    const text = typeof words[problem] === 'function' ? words[problem](id) : words[problem];
    const start = problem === 'link' || problem === 'number'; // the right thing to begin with, not a mistake
    const lines = [element('p', {}, ...withKeys(start ? `${text} ${words.next}` : text))];
    if (href) lines.push(element('a', { class: 'mini mini-main', href, target: '_blank', rel: 'noopener' }, id ? words.openAd : words.openLibrary), element('p', { class: 'grab-aside' }, words.privately));
    $('message').className = start ? 'grab-message' : 'grab-message grab-problem';
    $('message').replaceChildren(...lines);
    $('message').scrollIntoView({ block: 'nearest' });
  }

  function reset() {
    $('message').className = '';
    $('message').replaceChildren();
    $('found').hidden = true;
    $('found-ads').replaceChildren();
    $('grab').hidden = false;
  }

  const read = text => { try { return understand(text); } catch { return { problem: 'none' }; } };

  const STRAY = ['empty', 'text', 'other']; // not even the start of an ad
  let turn = 0; // of the last thing pasted, dropped or chosen: a file still being read gives way to what came after it

  // The box keeps a link, which is only the start, and never code.
  function answer(result) {
    turn += 1;
    if (!$('found').hidden && STRAY.includes(result.problem)) return; // a stray paste does not take the ads away
    reset();
    const start = result.problem !== 'text' && result.text || '';
    if ($('source').value !== start) $('source').value = start;
    if (result.problem) say(result); else show(result);
  }

  async function readFile(file) {
    turn += 1;
    const mine = turn;
    const result = file.size > MAX_BYTES ? { problem: 'large' } : read(await file.text().catch(() => ''));
    if (mine !== turn) return;
    if (result.problem === 'cut') answer({ problem: 'none' });
    else answer(result.problem && (STRAY.includes(result.problem) || result.text) ? { problem: 'file' } : result);
  }

  // Pasting works anywhere on the page, so nobody has to find the box first.
  document.addEventListener('paste', event => {
    event.preventDefault();
    const [file] = event.clipboardData.files;
    if (file && !event.clipboardData.types.includes('text/plain')) readFile(file); else answer(read(event.clipboardData.getData('text/plain')));
  });
  // Text that reaches the box without a paste event, typed or from a keyboard app: read once it is something, or on Enter.
  let typing = 0;
  $('source').addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      const result = read($('source').value);
      if (!STRAY.includes(result.problem)) answer(result);
    }, 900);
  });
  $('source').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    clearTimeout(typing);
    answer(read($('source').value));
  });

  // A picture or link of this page dragged about inside it is not a new ad.
  let ours = false;
  document.addEventListener('dragstart', () => { ours = true; });
  document.addEventListener('dragend', () => { ours = false; });
  document.addEventListener('dragover', event => { event.preventDefault(); if (!ours) $('box').classList.add('over'); });
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) $('box').classList.remove('over'); });
  document.addEventListener('drop', event => {
    event.preventDefault();
    $('box').classList.remove('over');
    if (ours) return;
    const [file] = event.dataTransfer.files;
    if (file) readFile(file); else answer(read(event.dataTransfer.getData('text/plain')));
  });
  $('file').addEventListener('change', async () => {
    const [file] = $('file').files;
    if (file) await readFile(file);
    $('file').value = ''; // so that choosing the same file again is a change too
  });
  $('again').addEventListener('click', () => { reset(); $('source').focus(); });

  for (const span of document.querySelectorAll('[data-keys]')) span.replaceWith(keys(span.dataset.keys));
  if (/\bSafari\//.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent)) $('safari').hidden = false;
  $('need-js').hidden = true;
  $('tool').hidden = false;
})();
