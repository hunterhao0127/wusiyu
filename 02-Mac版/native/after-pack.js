const { execFileSync } = require('node:child_process');
const { copyFileSync } = require('node:fs');
const path = require('node:path');

module.exports = ({ electronPlatformName, appOutDir, packager }) => {
  if (electronPlatformName !== 'darwin') return;

  const stage = path.join(__dirname, '.sparkle');
  const contents = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents');
  execFileSync('ditto', [
    path.join(stage, 'Sparkle.framework'),
    path.join(contents, 'Frameworks', 'Sparkle.framework')
  ], { stdio: 'inherit' });
  copyFileSync(path.join(stage, 'sparkle.node'), path.join(contents, 'Resources', 'sparkle.node'));
  copyFileSync(path.join(__dirname, 'Sparkle-LICENSE.txt'), path.join(contents, 'Resources', 'Sparkle-LICENSE.txt'));
};
