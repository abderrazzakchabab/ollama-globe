# Ollama GPU Hosts Globe

Interactive 3D globe visualizing the global distribution of publicly exposed Ollama instances with GPU, built with [CesiumJS](https://cesium.com/platform/cesiumjs/).

![Ollama GPU Hosts Globe](https://img.shields.io/badge/hosts-5%2C672-00ff88) ![Countries](https://img.shields.io/badge/countries-102-00ff88) ![License](https://img.shields.io/badge/license-MIT-00ff88)

## Features

- **5,672 hosts** plotted on a 3D rotating globe, geolocated by IP
- **Color-coded by VRAM** size: <8 GB, 8–16 GB, 16–24 GB, >24 GB, unknown
- **Categorized autocomplete search** — countries, cities, organizations, models, IPs, and host index (#42)
- **Click any point** to copy its `ip:port` to the clipboard for terminal testing
- **Hover tooltips** with full host info: index, IP, location, org, GPU, VRAM, running and available models
- **Keyboard shortcuts**: arrow keys + Enter in search dropdown, Spacebar toggles globe rotation
- **Dark terminal aesthetic** with green atmospheric glow and JetBrains Mono typography

## Tech Stack

- [CesiumJS](https://cesium.com/platform/cesiumjs/) for the 3D globe and atmosphere rendering
- [Carto dark basemap](https://carto.com/help/building-maps/basemap-list/) tiles (no Cesium Ion token required)
- Vanilla HTML / CSS / JS — no build step

## Data

The `hosts.json` file contains 5,672 records sourced from publicly exposed Ollama endpoints. Each entry includes:
- `ip`, `p` (port), `la`/`lo` (lat/lon)
- `o` (org), `co` (country), `ci` (city)
- `g` (GPU name), `v` (VRAM in GB), `vc` (VRAM category)
- `rm` (running models), `am` (available models), `mc` (model count)

IPs were geolocated using the [ip-api.com](http://ip-api.com) batch endpoint.

## Run Locally

```bash
git clone https://github.com/<your-user>/ollama-globe.git
cd ollama-globe
# Any static server works
npx serve .
# Open http://localhost:3000
```

## Screenshots

The globe defaults to a centered view over Europe/Asia. Search filters update visible points and the "Visible" counter in real time. Clicking any dot copies its `ip:port` and flashes the marker white.

## License

MIT
