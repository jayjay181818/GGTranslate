// Language packs for the offline engine. Each file has a fixed address, size and
// checksum. Only settings can download one, and no chat is part of the request.
const PACK_CACHE = 'offline-packs';
// Mozilla's public model storage. It doesn't allow cross-origin reads, so settings
// asks for access to this host before a download and gives it back afterwards.
const PACK_PERMISSION = { origins: ['https://storage.googleapis.com/*'] };
const PACK_HOST = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/';
// Pinned from Mozilla's model registry and translations-models-v2 records.
// Each tuple gives the download size, unpacked size and SHA-256 of the unpacked
// file. Keep the model, shortlist and shared vocabulary in the worker's order.
function offlinePack(source, revision, model, shortlist, vocabulary) {
  const pair = source + 'en';
  const prefix = source + '-en/' + revision + '/exported/';
  const file = (name, [download, size, sha256]) => ({ path: prefix + name + '.gz', download, size, sha256 });
  return [
    file('model.' + pair + '.intgemm.alphas.bin', model),
    file('lex.50.50.' + pair + '.s2t.bin', shortlist),
    file('vocab.' + pair + '.spm', vocabulary)
  ];
}

// Nightly models are opt-in and labelled Beta in the catalogue.
const BETA_PACKS = new Set(['az', 'nn']);
const OFFLINE_PACKS = {
  ar: offlinePack('ar', 'retrain_base-memory_X9fDxFreTOCslPKzb1CXTg',
    [23224456, 31561787, '7b7af0282dc5f4d8805b9a298c2fa828967e3f09ca10f1942ebeea0b2cfc12fa'],
    [2259861, 4627200, '4b45f14dbea40d368093a13563fc1ca48457ee70c1291c82b206f3baff210081'],
    [416700, 860035, '51b4ee3f828d10015464523d0b4f5a6c086b0b2a9bde716a581001cf6c260366']),
  az: offlinePack('az', 'h1-2025_Tm4nvtoLQnakAWSGhBZ-eA',
    [12740106, 17141051, 'fff0b00229e42e3df56be33ec903013aea80dbdd8fc0c3673f6249ab6102490f'],
    [2267101, 4820648, 'd534a8a29537e2539cac09d23360f27291765a030d424e108b9b0cabaa593672'],
    [418965, 835773, '9ae0beed517ad39a95b4e1ae95be4ddfdeba8b004139886d40a3a50874e16aa6']),
  be: offlinePack('be', 'next26-distil-bt_XYnREECUTc2uO371KfMnkA',
    [22664530, 31561787, 'bd7148a6eef3df7d631f4ad1ebc01cd5770404a224c3c35eb54a901ac5340563'],
    [2182133, 4484400, '2a18d88a7365ae7f6cd5786877f483ce17fb89e15c66d2bb0f38e55ff669393c'],
    [435603, 937488, '57157545394922bafc52ec143923d56b3fe59cb8101191bb2293e0d701aec731']),
  bg: offlinePack('bg', 'retrain_hr_WvwHu4k6TgmJ2YTvL4Mu2g',
    [22399269, 31561787, '78f7e6e1435cc2d4a29cf597f493187fe29ddb9ce9d3766c287e2e6d37052d01'],
    [2187053, 4355920, 'e661dfdd88aa9ff9606f237a60c910d97c2e710960199589579f628c5d8aa899'],
    [434940, 922482, '4bafad5fcc0e771ed82233d1e99d69dcb96487b430702f7e688615c8a61f3df4']),
  ca: offlinePack('ca', 'target-side-dedup_xxxxxxxxRxSxxxxxxxxxxA',
    [22787743, 31561787, 'b7f9c70823052f60c257eb1c4eff893abea3648aa9d1c23c8774e1e5ef061434'],
    [2257590, 4359552, '74880047539925630601d61aa6c29a0672046236ca6cf33eeaf6f6f6690e914e'],
    [409662, 810273, '6d22da90905873c2793d0805e34e5c27901b16e7e7a7a427696696f67dfe1f0e']),
  cs: offlinePack('cs', 'retrain_hr_EwWhUov8TP6D_oolATvbUA',
    [22830296, 31561787, 'c815273b31074492eaab0ccd78d33d7ac16f94088707ab2492abaedcb9ee0b75'],
    [2493702, 4990588, 'eba6bd9575251525f1941640ea0b6527a06e72a46421579eafea04d635ee20a8'],
    [412691, 815154, 'ee4b8ce15c8e1237c5f7a2d04741341beb0a5d5c09820f7ec08f13ee2b212755']),
  da: offlinePack('da', 'spring-2024_U1vVpsWWT-K4L9pRfP1K1g',
    [12525769, 17141051, '2c1ace24220c905404bbb1de14bfeda8a391ef8d6c56f3b193a9d3e340d99b12'],
    [2170970, 4489412, 'e5f50fba646e0d3cedf2957575aa84c3bdca6798ce32ccd63c956fc043d774a3'],
    [399344, 796018, 'b9392fcd9c53b802628d33a160f6eb52ca3d25a07ec9e015ab93b6bd5c7e8033']),
  de: offlinePack('de', 'retrain_hr2_WZOW24i4QJmIib61LeHfwg',
    [22403755, 31561787, '3e6f7c2c2425d10824797270b382bee718ff34af2cab9308841c82ca46dc6f20'],
    [2626658, 4945796, '113b98460468360cca68c042e1cddf49c4e1931cbb975ed04349c9a3bd607010'],
    [413879, 810073, '69f730becafa48e3bb2c244eab66456877c08959a02f2bd5519b5a3088b62f9c']),
  el: offlinePack('el', 'spring-2024_RJucgx7LRMKB9E4oSSzdtA',
    [12696541, 17141051, '0a43c3716156061494d995d0c88113e789f8d919e0c88a15bc1ad360e0482a8c'],
    [1851246, 4295860, '2c969b069b3d230feddd17db2d74eb658a9b33b960d2d40adbca5496c9784e85'],
    [419174, 894960, 'e1a1298cc2cf3968f3d7cc3b36bc463a4e1bf154272e8fb2f15142b54edc4349']),
  es: offlinePack('es', 'retrain_hr_HbNjJ60BTwmVTbhfFxuduA',
    [23288494, 31561787, '4aed7734152ae0045d1a69ae49c86cfda18f53c61f90e95e1d1de1c7c7c3b033'],
    [2543246, 4636248, 'e2610211d3b9577d012638fe7e7e74ed7b4b708ce96b9e792e67c282a6492daa'],
    [409312, 816054, '5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad']),
  et: offlinePack('et', 'retrain_hr_RNXxp-Q9Q4GRExCoMAT77Q',
    [22785077, 31561787, 'df844b3a6df906b2e0682fb7765694f35b351854db00f964896d9c8c365fbff3'],
    [2321326, 4625968, 'ad9750f3b41cb5686e561608271a0dc935fc827bf43226e579a6f48a3f6b5f11'],
    [414262, 817574, '89a3deea4ae7d674fb46a4dae39135dd4dfaac9786f2868d0b5bc5c0aca2ef83']),
  eu: offlinePack('eu', 'euen-finetranslations_Blfz7PCVT4qOGYPj9q6oMg',
    [23241057, 31561787, 'f0a31e26b381d6340b069da4d505e11d18ac91e42f0189d37ed5fe6aa3685ed4'],
    [1896953, 3738856, '4be647536631440bdf68c59d3de5720d8e87a482e0493ff41767488b4df1731d'],
    [412669, 826064, '8f0cdff0c5bca8ed24d91c415f428d8b208f4991087723f38c1c28b59896de89']),
  fi: offlinePack('fi', 'retrain_hr_C7-zSzS7Tm6zkOfVP7k0Gw',
    [22935246, 31561787, 'e3887341f18bcc7787d9b59eb1229b56eefce18d49b7ebf1e62c55d65a377321'],
    [2580517, 5195132, '8bad431e07b062ba47f363b76e4656cc743fd608316d8a4830a4315e44ac9abb'],
    [414280, 818770, '6a866911427f2916609ae89c7f2f04a78de3fdd8aa183039ecba986635d4f246']),
  fr: offlinePack('fr', 'retrain_hr_EFgIftH_RrCyzl5gjemVNg',
    [23175075, 31561787, '15f997bc0d13808b0b0fbd0786e684a3c8a52adcd8071844b76123fdacbf2b90'],
    [2649934, 4824120, '87c6752ea908f5f0347c10ac0cf7d80d9c2f4f20c81c90168f3e8230b56d4440'],
    [409706, 814404, '783abf3abe075afdf8d85d233994bef2c3a064e935ab1bed946820aff6ac002a']),
  gl: offlinePack('gl', 'gl-finetranslations_M9yGl6Y4Q5ysCI8bqEZfTQ',
    [23054964, 31561787, '7e8ea0279166c72b0b430327533c643a88f26e80e4a9f9f294244a84213f3e6d'],
    [2191952, 4367596, 'fea6d0e1ea5d5e8e5f7207e4572867fb8f8d8b3f5f983a33067a06b218ab287f'],
    [410400, 827023, '5157bf2e08eeac7b98703bf50a14653eab84607bb707a00db81585f61c814a6c']),
  hbs: offlinePack('hbs', 'hbs_d85wHYN_SUmGIqekvLSNjA',
    [22949263, 31561787, '744c61ec0b987c44717f192fcebda7c2a1ac34f5cbfb56672771d28ff79c82c7'],
    [2578631, 5155408, 'dccff06320cb87aaa6f93c246038b453d0d0c6f47fa3acd1162f104ac6a2c43f'],
    [410336, 817335, '320561e2cef014a6d626a64822add3a387c91f609f23ea3b7f421d194075c14c']),
  he: offlinePack('he', 'h1-2025_IZKPrf3xQaKu56F3zmH0cw',
    [12999905, 17141051, '7291cab3ec483b8cf524da96201fe947dca8c550132be21a06badeb946b5c079'],
    [2232949, 4636028, '427c88732cb93b28d2a947cace79f62aabceb7d6f4438516e85994b14a73b68e'],
    [411769, 845177, '45f5d413b9208c5f24340ab0e20a63604a572784d289baa2d788deea946f79a2']),
  hi: offlinePack('hi', 'h1-2025_IcUQD-GbSJWB6WV08oDoEw',
    [12752013, 17141051, 'c82fd6ed3794b79fb9dde0718a22324502a408a9eca73497b5d0a4b8024ec6de'],
    [2319675, 4605984, 'e789be33dfdb639e98f5cf9eb01aa945ec3c882f68f3c8860389cf846f0112d8'],
    [430096, 925436, '9cbc02094ac2ebd75211b3bb6789a9d6fa112ce3c08e897f1645f18b21fbab00']),
  hu: offlinePack('hu', 'next26_ehk9UNnTTNCsQ0eZhWcNXg',
    [22582446, 31561787, '477d9ff69eaaf692e9c87b5bad681748f56da2f81b0dd393665c90f5d6f7d55e'],
    [2433968, 4847184, '9d701f7b9c7472ff0a02154983d67136ef50052b5955fbf32ced0eb8377d235c'],
    [421716, 832895, '77f61965a24b93eef9805d32049791b05fdc351ec4b3dfb938995f947390149c']),
  id: offlinePack('id', 'spring-2024_Yl0wXq-iQE6G9PpA3AQfcg',
    [13010657, 17141051, 'eeed3d8c2c78ec7011b31b2419e1d2dfdf2a7cc0ee0dbb1fcd164c934cb5d328'],
    [1818222, 4050348, '7a543087d4e9c1fe2f6b6f735b5e31aeadab80235e734c0388278722042ee3a2'],
    [379859, 772941, 'a2dd1462abd17cccbbf3fefc562131f06b293f8ff6a5efad73ebb0176810d835']),
  is: offlinePack('is', 'docmt-vocab_I4Fy2MnOQHSOT4SYlCjPWw',
    [23229378, 31561787, 'd2c285755d37f710458f1a49db5391a123e4e41ca7bd9829dd87cc61e4907ee6'],
    [2012853, 3951884, '0655d05ccaf3cd2a01f910ef542455b7b14e66d96f6c95889079b9ca1ee168cf'],
    [412304, 808315, '5c69f0c81f6198f5615ac5aad9d89eb81a46ae8ea396a9e8e274a76409d35e13']),
  it: offlinePack('it', 'retrain_hr_d1nPDwVeSD6t-HdtWA4xNg',
    [23301774, 31561787, '21b70978ce2f3b4da7a06b5de86a09abe3acd30b9eee1b2ebb3582b9bad790bf'],
    [2532929, 4713616, '0700d6d70b30490e68ff9deca0b45b80310745b491855bde3a13e1692d0cbce1'],
    [407598, 812724, '3ef0211d4ae6db21440892f180f2019fe2bfc110a330ffa9d2eca9665e4f2bc5']),
  ja: offlinePack('ja', 'cjk_retrain_base-memory_NLRJLD_pQFyrvgKtbie2nA',
    [32577435, 43977787, '3a603e20bfe1be86071913f9e23ab5129075bc0a8490151020ac4821e4f17302'],
    [4819610, 9348172, '525f412f0d210536c2933c78ae395fa0bf2b5ee6cc5dda61ebc2e79410ebaee4'],
    [746616, 1443222, '5cb217758bae05877bb3f0c2f612e4e7c1e4cb03c10db11f4a47098d7ae62919']),
  ko: offlinePack('ko', 'cjk_retrain_base-memory_QgYNtG3BTzKBFSV1wl06Pg',
    [32152814, 43977787, '7cb30cbc0a86e242084756445268a2346136771c92b884d9b4ebb077f67d5507'],
    [4381854, 8617516, 'b26291f063ce216a74239275f0485534a38111203e59d42a2a56ba62d6eeb196'],
    [706864, 1410063, '1c72b740ab793cdc3a8f16913dd6b4e806c77421077dd2d85edeb7be38418598']),
  lt: offlinePack('lt', 'spring-2024_aAroslw9Ru-c5cam6SvLBg',
    [12571257, 17141051, '0aa4571ede6f68db2f14d2662875b4d2e6323aeccd75e3b4377ab9072a22db70'],
    [2308876, 4724124, 'f687821f4074063031b7857bd61232b4ef520f3cbac5a80d59993b27bf10a032'],
    [403960, 807623, 'df3c6b7e9aa74ab4cce9f4ec73a44aac80be05fcd41ae55198a92c07c5ee3109']),
  lv: offlinePack('lv', 'spring-2024_fkUrjGNcQiWrTQ5BcYbkgg',
    [12689153, 17141051, '7a96dd363ae9b4485aa254ddbff042223a565a20bfe5ba0ba29b94d8ded0406a'],
    [2131786, 4214476, 'dff852d317f80169899e2e1132277cf922fa7a117b060e09a14dd19c0e1a02b8'],
    [407237, 815278, '585a265757c071f5694d1bb7e65b73f38b1d065a62cda61510fa6c54fb87d2c9']),
  nl: offlinePack('nl', 'retrain_hr_JbTCb42HREGvK8d6aOCjFQ',
    [22647743, 31561787, 'ff987741ff15a5d94fff16cbef28f2b0a85a6e9547d982fad60ac09d16d11270'],
    [2616098, 4862412, '811ac8f9dcbd12706e2d73a7057a7bbe6b9f0607d15170ffe9439977e8229b41'],
    [410222, 807708, 'c09588ca5662b230ed65bd39a07f58d9f7dd21c3a19e4aeb1bff39bf3b297c56']),
  nn: offlinePack('nn', 'statmt_xxxxxxxxRxSxxxxxxxxxxA',
    [10465158, 12980780, '17550943381bdfae30b1d8ee29b33b2da2c9ae4d4b9749e2e66b2946e27dce7d'],
    [731899, 1506236, 'b19abe7154430c1ee321e29391b14b2752c3350c3fbfcd1caf1ef7a0f9a30a97'],
    [269397, 510942, '14625622062046b7c44eb79652efb113518bf4b52fa1b98a949934b7a94b0273']),
  no: offlinePack('nb', 'h1-2025_YKogHXi6Q4es3P7fEWEaBw',
    [13193689, 17141051, '00ab7b969156f6c948be59dad4755e47a24eeb31aa39f02f1de7bce43081cc2a'],
    [2308582, 4517876, 'cc07976874c905e859918be71d3fe993c9ec8696d986db2418bb1a16ff4ea500'],
    [409135, 802367, '23eb1743070efac5a447f4f72aafda69b1985af272cece85a2f0bb08e6fcdeef']),
  pl: offlinePack('pl', 'retrain_hr_HLLa6ZwsSomB0kyBr7Iz6w',
    [22630393, 31561787, '06dbab3baa3bbceab746bc6a3bba807878f38536382c03acddf59d3edf3b5d94'],
    [2489764, 4964208, 'b295dfefa7022a62e105276e8c39fdfd67bffe588f4fd78583edd4e04ee0cb3b'],
    [413194, 821612, '2000f182efa8ce5f69bc3f9e574666b5bc2c0af684eedd32f69d15aa9021ea85']),
  pt: offlinePack('pt', 'retrain_hr_drxrs5bGSsOWvfK9lyZISw',
    [22700409, 31561787, '7b854f1ec5a485dd33efd7c1bc01dd7d5a57f566957c5e47722af333f0ce9157'],
    [2487847, 4634492, '2685d8b6530be92a4db4cc61f15a097eb114552be15cb6c1699e9d2d99d24470'],
    [408686, 816726, 'd9f46182823d5bbc84201252b2dfcac28f63e561f0ec827ed858f241864c9def']),
  ro: offlinePack('ro', 'spring-2024_RwH0W_MDRK2BmZA6VzAmBg',
    [12722200, 17141051, 'e7542557fc6dbafacddae7b48e67fcdb07bd67b3fb55a76139edf366eca5dbdb'],
    [2159556, 4691708, 'd242745eadff6f345784fccf1d58046061501b28c8190ba5912a9da5f056cd2f'],
    [396717, 800832, '2a690fbcd1b79bc9b99c43d582252720e0900245c82ecc813c8eb05cf063fd0c']),
  ru: offlinePack('ru', 'next26_RSpwfHrcSUC_rKTnhOEXzw',
    [22805722, 31561787, 'aa0efa194b3dbd2da129ba0b8db8ef139126cb0914e57072f62061294746f1e2'],
    [2139703, 4397908, 'c944e753f298bbdf6506388de7257fb48cbd12c83e2807e2c284fc323771895b'],
    [441622, 952371, 'de8af5f87e231ee4016cec4bb482e6b584cb1ca34dcb624fc7b8398f25bb35df']),
  sk: offlinePack('sk', 'spring-2024_TD01UwWXRKacv3wnYeVKbg',
    [12821519, 17141051, '1686f94838ace314719e945606a09a66dafd40847dd3fd352ad3f7a969aac62f'],
    [2348184, 4913324, '18577a7ded6b9957c948f2a384683f7ce09def42336c8141eee7ba86b79e2c8e'],
    [405122, 808082, '7d25655bd15f34d77db5d2cb96a51c7943c5528f37f83b677a09bb0ea4e4f59b']),
  sl: offlinePack('sl', 'h1-2025_TCeLyjkQRL2YbTXrUhTlAg',
    [23730414, 31561787, '9d15df58b60048366de4f7b6e727157ffdaea3a0fd1c1759ce232b057e2f991c'],
    [2138548, 4320484, 'f456a49e437ccb4a547e4b51480e29c8b83f11e26a3713af35b078cd4dd255cc'],
    [398535, 803078, '54ed331d3435e2bdc5b02462180197b77631f466fc0e61897b5469449857dd2b']),
  sq: offlinePack('sq', 'h1-2025_I8xy7KMeQoe3mMEV3umzfQ',
    [12593638, 17141051, '4b0ce319e7c8f7e1836ce18cb6522c83268e8cff54f2a7f5dcef270250a44475'],
    [2165940, 4256516, 'b2f51df0bc14b9f89a29d39652a80167ef413eb1579957ecea825cb0a7575c60'],
    [410423, 820200, '6b7ce057b54ed983eb47087254ea8673e20a857739fc5b57874c80c3301bb91d']),
  sv: offlinePack('sv', 'spring-2024_ObaRXwXeSW6HA_-J5_dE-g',
    [12847259, 17141051, '92d79e2725718b84aed486473bdfcbe6bba3e7094922d4bead8a121cfa346372'],
    [2165215, 4645680, '1c4640765e806d905cdc4f51158f6f869c78709b9e8a43070877965fa13c160e'],
    [397625, 793049, '93427195fac4125722ed778707478ef78cb77b3fdf1ed5b93bee9fd36e30a8ec']),
  th: offlinePack('th', 'new-opuscleaner-en-th_aIiNAAZbRny4ODcYGOMlEA',
    [22974117, 31561787, 'f70a501324743668b031bee19cd001a66839e8e5dfc0b4a1c44d5ea99d4e8d66'],
    [2239323, 4487056, '3a7661a7f5c811c83f05f53008083b042fea0334fc6044ca1fda4982a8d48453'],
    [451231, 995429, 'b625d3dcdfa2b4bbec496c9a0a30d169c917464ac5ea75506c0699972fea95f0']),
  tr: offlinePack('tr', 'statmt_xxxxxxxxRxSxxxxxxxxxxA',
    [12362908, 17140836, 'bd18594ac5a7f1d9997e7ea5bd80272082219cf8b1ce604766e4f207eb86abbf'],
    [2470683, 4662492, 'd3374ab5267a73ee1aa1d926a298bd349426835f40856991ee959bc5cd4f9fce'],
    [409060, 811353, 'ed328e589a3ccd70fd3ce7773fc3c01d8b7b18c687464cacf17fd40a8c0daadd']),
  uk: offlinePack('uk', 'spring-2024_WEPBsc-zQWSDn34b5KFscw',
    [12677432, 17141051, '2e7b8bc9d2569d8b4ae244e964cdc343a0aa3735cc83ecb664be84a37cb45f48'],
    [1790588, 3914120, '32b5e0df493671a223cb5cb32430181cbb7fe6b5562c91dbc3d35410d37e5ff6'],
    [415266, 886410, '8b51480dfc4ca2d7a08d2bfdaa9e57353ca97e6cf3d5f9aba4c0179d3665bfc0']),
  vi: offlinePack('vi', 'spring-2024_Nc0SHbrgQaiFt4_FmKBXOA',
    [12914609, 17141051, 'de4bf2b9ffb4d910e32720ec3a43655fb6f4062ce5219332f824fc1bdca7a5f4'],
    [1887658, 3910184, '3a071ed3d982f6eb6ee116b84067bf70041e4229e43ea65ecb6d7c2796e8851b'],
    [375643, 757250, 'cb152765d1e71ea3cf96fdb339c764b7201be7b9ab32e20cfebcf16a20fc0939']),
  zh: offlinePack('zh', 'cjk_retrain_base-memory_cNY_yaJCStGwnTeXgW8A5w',
    [32726806, 43977787, '5cd149601802fc8a18124a1c1306144dbbedc058630c4ddb2d53aa76fa9c7c06'],
    [4822158, 9219192, '8524dd4c93ffd7f0ae7be32f77a7c14fea7cdbbebe34ea6ad0ec368d5ddd8b13'],
    [738862, 1359697, 'dff594318ab7d8b7b60b844ab98ebe6b932ae8045fab15235404c787715965b3'])
};

const packSize = (language) => OFFLINE_PACKS[language].reduce((total, { download }) => total + download, 0);

async function storedPacks() {
  const cache = await caches.open(PACK_CACHE);
  const urls = new Set((await cache.keys()).map((request) => request.url));
  return new Set(Object.keys(OFFLINE_PACKS).filter((code) =>
    OFFLINE_PACKS[code].every(({ path }) => urls.has(PACK_HOST + path))));
}

// Returns the stored files, or null if any is missing.
async function readPack(language) {
  const cache = await caches.open(PACK_CACHE);
  const files = await Promise.all(OFFLINE_PACKS[language].map(({ path }) => cache.match(PACK_HOST + path)));
  return files.every(Boolean) ? files : null;
}

async function downloadFile({ path, size, sha256 }, signal, progress) {
  const response = await fetch(PACK_HOST + path, {
    signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer'
  });
  if (!response.ok) throw new Error('Download refused');
  const bytes = new Uint8Array(size);
  let downloaded = 0;
  const count = new TransformStream({
    transform(chunk, controller) {
      downloaded += chunk.length;
      progress(downloaded);
      controller.enqueue(chunk);
    }
  });
  const reader = response.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip')).getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > size) {
      reader.cancel().catch(() => {});
      throw new Error('Unexpected file');
    }
    bytes.set(value, received);
    received += value.length;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const actual = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  if (received !== size || actual !== sha256) throw new Error('Unexpected file');
  return bytes;
}

// Files that pass their check are kept, so a cancelled download can continue.
async function downloadPack(language, signal, progress) {
  const cache = await caches.open(PACK_CACHE);
  const total = packSize(language);
  let finished = 0;
  for (const file of OFFLINE_PACKS[language]) {
    if (!await cache.match(PACK_HOST + file.path)) {
      const bytes = await downloadFile(file, signal, (downloaded) => progress(Math.min(1, (finished + downloaded) / total)));
      if (signal.aborted) throw signal.reason;
      await cache.put(PACK_HOST + file.path, new Response(bytes));
    }
    finished += file.download;
    progress(finished / total);
  }
  if (signal.aborted) throw signal.reason;
}

async function deletePack(language) {
  const cache = await caches.open(PACK_CACHE);
  await Promise.all(OFFLINE_PACKS[language].map(({ path }) => cache.delete(PACK_HOST + path)));
}
