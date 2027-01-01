import type { Plugin } from '@docusaurus/types';

const platforms = {
  macOS: { 'Apple silicon': '-macos-arm64.dmg', Intel: '-macos-x64.dmg' },
  Windows: { Installer: '-setup.exe', 'Installer · ARM64': '-setup-arm64.exe' },
  Linux: {
    'AppImage · x64': '-x86_64.AppImage',
    'AppImage · ARM64': '-arm64.AppImage',
    'Debian · x64': '_amd64.deb',
    'Debian · ARM64': '_arm64.deb',
    'RPM · x64': '.x86_64.rpm',
    'RPM · ARM64': '.aarch64.rpm',
  },
};

export type Release = {
  tag: string;
  downloads: { platform: string; links: { label: string; href: string }[] }[];
};

export const releasesPlugin = (): Plugin<Release> => ({
  name: 'desktop-releases',
  async loadContent() {
    try {
      const response = await fetch('https://api.github.com/repos/magiksoft/aider-desk/releases/latest', {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
      const { tag_name: tag, assets } = (await response.json()) as { tag_name: string; assets: { name: string }[] };
      if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error('Unrecognized release tag');
      const downloads = Object.entries(platforms).map(([platform, formats]) => {
        const links = Object.entries(formats).flatMap(([label, suffix]) => {
          const asset = assets.find(({ name }) => name.startsWith('aider-desk') && name.endsWith(suffix));
          if (!asset) return [];
          return [
            { label, href: `https://github.com/magiksoft/aider-desk/releases/download/${tag}/${encodeURIComponent(asset.name)}` },
          ];
        });
        return { platform, links };
      });
      return { tag, downloads: downloads.filter(({ links }) => links.length > 0) };
    } catch (error) {
      console.warn('Using the GitHub Releases link instead of individual installers:', error);
      return { tag: '', downloads: [] };
    }
  },
  async contentLoaded({ content, actions }) {
    actions.setGlobalData(content);
  },
});
