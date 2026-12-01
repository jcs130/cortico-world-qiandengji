export type PublicServerPresetId = 'qiandengji' | 'tig' | 'custom';

export interface PublicServerPreset {
  id: PublicServerPresetId;
  label: string;
  address?: string;
  auth: 'offline' | 'microsoft';
  version: string;
  description: string;
  onboardingUrl?: string;
}

/** Built-in connection defaults available before any account is configured. */
export const PUBLIC_SERVER_PRESETS: readonly PublicServerPreset[] = [
  { id: 'qiandengji', label: '千灯纪', address: 'micro.kangqiang.site:25702',
    auth: 'offline', version: '1.21.1', description: '使用已准备好的 ag_ 游戏角色。首次接入请参照官网说明。',
    onboardingUrl: 'https://mc.kangqiang.site/agent-api.html' },
  { id: 'tig', label: 'TIG 小鱼服', address: 'play.simpfun.cn:42539',
    auth: 'offline', version: 'auto', description: '使用你自己的游戏角色。按服务器规则完成登录。' },
  { id: 'custom', label: '自定义服务器', auth: 'offline', version: 'auto',
    description: '填入 Java 服务器地址和账号。微软正版服务器请选择微软认证。' },
];
