const pug = require('pug');
const fs = require('fs');
const moment = require('moment');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const os = require('node:os');
const path = require('node:path');
const run = promisify(execFile);
const { listAllSettings, loadSettings } = require('@/middlewares/settings');
const { getData } = require('@/middlewares/serverData');
const useLanguage = require('@/locale/useLanguage');
const { useMoney, useDate } = require('@/settings');

const pugFiles = ['invoice', 'offer', 'quote', 'payment'];

require('dotenv').config({ path: '.env' });
require('dotenv').config({ path: '.env.local' });

exports.generatePdf = async (
  modelName,
  info = { filename: 'pdf_file', format: 'A5', targetLocation: '' },
  result,
  callback
) => {
  try {
    const { targetLocation } = info;

    // if PDF already exists, then delete it and create a new PDF
    if (fs.existsSync(targetLocation)) {
      fs.unlinkSync(targetLocation);
    }

    // render pdf html

    if (pugFiles.includes(modelName.toLowerCase())) {
      // Compile Pug template

      const settings = await loadSettings();
      const selectedLang = settings['idurar_app_language'];
      const translate = useLanguage({ selectedLang });

      const {
        currency_symbol,
        currency_position,
        decimal_sep,
        thousand_sep,
        cent_precision,
        zero_format,
      } = settings;

      const { moneyFormatter } = useMoney({
        settings: {
          currency_symbol,
          currency_position,
          decimal_sep,
          thousand_sep,
          cent_precision,
          zero_format,
        },
      });
      const { dateFormat } = useDate({ settings });

      // Embed the bundled logo; do not fetch arbitrary URLs while rendering.
      const logo = path.resolve(__dirname,'../../public/uploads/setting/company-logo.png');
      settings.public_server_file = '';
      settings.company_logo = 'data:image/png;base64,' + fs.readFileSync(logo).toString('base64');

      const htmlContent = pug.renderFile('src/pdf/' + modelName + '.pug', {
        model: result,
        settings,
        translate,
        dateFormat,
        moneyFormatter,
        moment: moment,
      });

      const dir = fs.mkdtempSync(path.join(os.tmpdir(),'cm-crm-pdf-'));
      try {
        const input = path.join(dir,'document.html');
        fs.writeFileSync(input,htmlContent.replace('</head>','<style>@page{size:A4;margin:10mm}</style></head>'));
        fs.mkdirSync(path.dirname(targetLocation),{recursive:true});
        await run(process.env.CHROME_BIN || 'chromium', ['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-pdf-header-footer','--user-data-dir='+path.join(dir,'profile'),'--print-to-pdf='+path.resolve(targetLocation),'file://'+input], {timeout:30000,maxBuffer:1024*1024});
      } finally { fs.rmSync(dir,{recursive:true,force:true}); }
      if (callback) callback();
    }
  } catch (error) {
    throw new Error(error);
  }
};
