"""Server-only bilingual Quiz question inventory.

Each language has a prompt followed by four choices.
The first source choice is correct.
Choices are shuffled when creating a round.
"""

QUESTION_DATA = """
g01|culture|Satrançta her oyuncu kaç taşla başlar?|16|12|18|20|Şahmatda hər oyunçu neçə fiqurla başlayır?|16|12|18|20
g02|culture|Bir haftada kaç gün vardır?|7|5|6|8|Bir həftədə neçə gün var?|7|5|6|8
g03|culture|Bir yılda kaç ay vardır?|12|10|11|13|Bir ildə neçə ay var?|12|10|11|13
g04|culture|Standart bir piyanoda kaç tuş vardır?|88|64|76|92|Standart pianoda neçə klaviş var?|88|64|76|92
g05|culture|Olimpiyat sembolünde kaç halka vardır?|5|3|4|6|Olimpiya rəmzində neçə halqa var?|5|3|4|6
g06|culture|Trafik ışığında hangi renk dur anlamına gelir?|Kırmızı|Yeşil|Mavi|Beyaz|Svetoforda hansı rəng dayanmaq mənasını verir?|Qırmızı|Yaşıl|Mavi|Ağ
g07|culture|Artık yıl kaç gündür?|366|364|365|367|Uzun il neçə gündür?|366|364|365|367
g08|culture|Kaç ana yön vardır?|4|2|6|8|Neçə əsas coğrafi istiqamət var?|4|2|6|8
g09|culture|Standart klasik gitarda kaç tel vardır?|6|4|5|8|Standart klassik gitarada neçə sim var?|6|4|5|8
g10|culture|Bir saat kaç dakikadır?|60|30|90|100|Bir saat neçə dəqiqədir?|60|30|90|100
c01|geography|Türkiye'nin başkenti neresidir?|Ankara|İstanbul|İzmir|Bursa|Türkiyənin paytaxtı haradır?|Ankara|İstanbul|İzmir|Bursa
c02|geography|Azerbaycan'ın başkenti neresidir?|Bakü|Gence|Şeki|Sumgayıt|Azərbaycanın paytaxtı haradır?|Bakı|Gəncə|Şəki|Sumqayıt
c03|geography|Dünyanın en büyük okyanusu hangisidir?|Pasifik|Atlas|Hint|Arktik|Dünyanın ən böyük okeanı hansıdır?|Sakit okean|Atlantik okeanı|Hind okeanı|Şimal Buzlu okeanı
c04|geography|Deniz seviyesine göre dünyanın en yüksek dağı hangisidir?|Everest|K2|Kilimanjaro|Elbruz|Dəniz səviyyəsinə görə dünyanın ən hündür dağı hansıdır?|Everest|K2|Kilimancaro|Elbrus
c05|geography|Gize piramitleri hangi ülkededir?|Mısır|Yunanistan|İtalya|Hindistan|Giza piramidaları hansı ölkədədir?|Misir|Yunanıstan|İtaliya|Hindistan
c06|geography|Coğrafi Güney Kutbu hangi kıtadadır?|Antarktika|Asya|Avrupa|Afrika|Coğrafi Cənub qütbü hansı qitədədir?|Antarktida|Asiya|Avropa|Afrika
c07|geography|İtalya'nın başkenti neresidir?|Roma|Milano|Napoli|Venedik|İtaliyanın paytaxtı haradır?|Roma|Milan|Neapol|Venesiya
c08|geography|Japonya'nın başkenti neresidir?|Tokyo|Osaka|Kyoto|Nagoya|Yaponiyanın paytaxtı haradır?|Tokio|Osaka|Kioto|Naqoya
c09|geography|Fransa'nın başkenti neresidir?|Paris|Lyon|Marsilya|Nice|Fransanın paytaxtı haradır?|Paris|Lion|Marsel|Nitsa
c10|geography|Sahra Çölü hangi kıtadadır?|Afrika|Asya|Avrupa|Avustralya|Sahara səhrası hansı qitədədir?|Afrika|Asiya|Avropa|Avstraliya
b01|science|Saf su normal atmosfer basıncında kaç derecede donar?|0|10|50|100|Saf su normal atmosfer təzyiqində neçə dərəcədə donur?|0|10|50|100
b02|science|İnsanların hücresel solunum için ihtiyaç duyduğu gaz hangisidir?|Oksijen|Helyum|Neon|Argon|İnsanların hüceyrə tənəffüsü üçün ehtiyac duyduğu qaz hansıdır?|Oksigen|Helium|Neon|Arqon
b03|science|Dünya'nın doğal uydusu hangisidir?|Ay|Mars|Venüs|Güneş|Yerin təbii peyki hansıdır?|Ay|Mars|Venera|Günəş
b04|science|Bitkiler fotosentez için hangi enerji kaynağını kullanır?|Işık|Ses|Rüzgâr|Elektrik akımı|Bitkilər fotosintez üçün hansı enerji mənbəyindən istifadə edir?|İşıq|Səs|Külək|Elektrik cərəyanı
b05|science|Kızıl Gezegen olarak bilinen gezegen hangisidir?|Mars|Venüs|Satürn|Merkür|Qırmızı planet kimi tanınan planet hansıdır?|Mars|Venera|Saturn|Merkuri
b06|science|Güneş Sistemi'nin en büyük gezegeni hangisidir?|Jüpiter|Dünya|Mars|Neptün|Günəş sisteminin ən böyük planeti hansıdır?|Yupiter|Yer|Mars|Neptun
b07|science|İnsan vücudunda kanı pompalayan organ hangisidir?|Kalp|Akciğer|Mide|Böbrek|İnsan bədənində qanı dövr etdirən orqan hansıdır?|Ürək|Ağciyər|Mədə|Böyrək
b08|science|Hangi hayvan bal üretir?|Bal arısı|Kelebek|Karınca|Uğur böceği|Hansı heyvan bal istehsal edir?|Bal arısı|Kəpənək|Qarışqa|Parabüzən
b09|science|Aşağıdakilerden hangisi memelidir?|Yunus|Köpek balığı|Ahtapot|Alabalık|Aşağıdakılardan hansı məməlidir?|Delfin|Köpəkbalığı|Səkkizayaq|Forel
b10|science|Havada hangisi daha hızlı yayılır?|Işık|Ses|İkisi eşittir|Hiçbiri|Havada hansı daha sürətlə yayılır?|İşıq|Səs|Hər ikisi eynidir|Heç biri
m01|math|7 × 8 kaçtır?|56|48|54|64|7 × 8 neçədir?|56|48|54|64
m02|math|144 ÷ 12 kaçtır?|12|10|11|14|144 ÷ 12 neçədir?|12|10|11|14
m03|math|200 sayısının yüzde 25'i kaçtır?|50|25|75|100|200 ədədinin 25 faizi neçədir?|50|25|75|100
m04|math|Bir üçgenin kaç kenarı vardır?|3|4|5|6|Üçbucağın neçə tərəfi var?|3|4|5|6
m05|math|9 sayısının karesi kaçtır?|81|18|72|90|9 ədədinin kvadratı neçədir?|81|18|72|90
m06|math|Bir kilometre kaç metredir?|1000|100|500|10000|Bir kilometr neçə metrdir?|1000|100|500|10000
m07|math|125 + 75 kaçtır?|200|175|190|225|125 + 75 neçədir?|200|175|190|225
m08|math|64 sayısının karekökü kaçtır?|8|4|6|16|64 ədədinin kvadrat kökü neçədir?|8|4|6|16
m09|math|Aşağıdakilerden hangisi asal sayıdır?|17|15|21|27|Aşağıdakılardan hansı sadə ədəddir?|17|15|21|27
m10|math|Düz açı kaç derecedir?|180|90|270|360|Açıq bucaq neçə dərəcədir?|180|90|270|360
"""
