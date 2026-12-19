// Firefox build: same code; MV3 with an event page (scripts) instead of a service worker, and a sidebar instead of Chrome's side panel.
import fs from 'node:fs';
const [src, dst] = process.argv.slice(2);
const m = JSON.parse(fs.readFileSync(src, 'utf8'));
m.background = { scripts: ['lib/export.js', 'lib/model.js', 'lib/db.js', 'background.js'] };
delete m.side_panel;
m.permissions = m.permissions.filter(p => p !== 'sidePanel');
m.sidebar_action = { default_panel: 'panel.html', default_title: 'Chat Almanac', default_icon: m.icons, open_at_install: false };
m.browser_specific_settings = { gecko: { id: 'chat-almanac@arvtekearn', strict_min_version: '142.0', data_collection_permissions: { required: ['none'] } } };
fs.writeFileSync(dst, JSON.stringify(m, null, 2) + '\n');
