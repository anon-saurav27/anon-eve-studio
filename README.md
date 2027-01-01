# anon-eve-studio

![Release](https://img.shields.io/github/v/release/anon-saurav27/anon-eve-studio?style=flat-square&color=0284c7)
![License](https://img.shields.io/github/license/anon-saurav27/anon-eve-studio?style=flat-square&color=16a34a)
![EVE-NG](https://img.shields.io/badge/EVE--NG_Community-6.2.0--4-334155?style=flat-square)
![Stars](https://img.shields.io/github/stars/anon-saurav27/anon-eve-studio?style=flat-square&color=eab308)

Make **EVE-NG Community Edition** easier and faster to use — **plug cables while routers are ON**, add clean **IP & subnet labels right on your diagram**, **copy ready-to-paste router IP configs**, and **share your labs to GitHub or your website in one click**.

No router images are modified. Everything is backed up automatically. You can uninstall and go back to stock EVE-NG in 5 seconds.

<!-- Hero demo GIF + HD video walkthrough -->
![anon-eve-studio walkthrough](docs/demo.gif)

Watch the smooth HD walkthrough video: **[docs/demo.mp4](docs/demo.mp4)**

---

## What It Adds (In Plain English)

1. **Connect Cables While Devices Are ON (Live Hot-Link)**
   - Normally in EVE-NG Community, you have to stop a router just to plug or unplug an Ethernet cable.
   - With this add-on, you can connect, disconnect, and move **Ethernet cables live** while QEMU, IOL, Dynamips, VPCS, or Docker devices keep running.
   - *(Serial cables still require stopping the node for safety.)*

2. **Clean IP & Subnet Labels on Your Topology**
   - Dark subnet badges sit cleanly **above** the cable lines (and rotate with your cables when you drag routers around).
   - Green port labels (`e0/0`, `e0/1`) stay on top of the lines so wires never cut through text.
   - Host IP hints (`.1`, `.2`, `.5`, `.6`) show which router gets which IP.
   - If two cables cross in an **X**, the subnet labels automatically move aside so they stay readable.
   - **Drag any subnet pill or loopback label in any direction (360°)** to place it cleanly anywhere on your diagram, or click **Reset Dragged Positions** to snap them back.
   - **Smart LAN Auto-IP:** automatically detects L2 switches and assigns **one shared private subnet** (`192.168.x.0/24`, `10.x.0.0/24`, or `172.16.x.0/24`) per switch broadcast domain, keeps L2 switchports clean, and adds automatic default gateways for VPCS/Linux hosts. Override any device's role (**Router / L2 Switch / Host**) in **Loopbacks** if you run an L3 switch or Linux router.
   - **Bulk Clear tools:** clear a single link, selected rows, LAN/switch IPs only, or all IPs in one click.
   - Add **Loopback / LAN subnets** next to any device (for example `10.1.1.0/24`, `1.1.1.1/32`).
   - Change label text size anytime with **`A−`** / **`A+`** (`9px`–`20px`).

3. **Copy Ready-to-Paste Router IP Configs**
   - Open **IP Planner → CLI Config** (or right-click any router → **Copy IP CLI Config**) to copy interface IPs, `no shutdown`, and loopback commands.
   - Supports Cisco IOS/IOL, IOS-XE, IOS-XR, NX-OS, Arista EOS, Juniper JunOS, VyOS, MikroTik, VPCS, and Linux.
   - Your IP plan is saved **inside the `.unl` lab file** — it never edits your EVE images.

4. **One-Click GitHub & Website Lab Sharing**
   - Click **Publish** to download a clean ZIP bundle containing:
     - `README.md` (with your diagram + IP table + device list)
     - `topology.svg` (sharp vector image)
     - `topology.html` (interactive web viewer — zoom, pan, click routers to inspect IPs & copy CLI!)
     - `topology.json` (structured lab data for your own website)
     - `<lab-name>.unl` (UUID stripped so anyone can import it cleanly)
     - `configs/*.cfg` (exported startup configs or generated IP configs)
   - Or **push directly to GitHub** from your browser (and auto-update `labs-index.json` for a website lab gallery).
   - Also gives you copy-paste **`<iframe>` embed code** for blogs, WordPress, or personal websites.

---

## Screenshots

### Clean Arranged Topology (Routers, Firewall, L2 Switches, VPCs & Shared Private LANs)
![Clean EVE-NG Topology with IP Labels](docs/topology.png)

### Live Ethernet Hot-Link (Connect Cables While Devices Are ON)
![Live Ethernet Hot-Link Enabled on Running Nodes](docs/live-hotlink.png)

### Click Any Cable — Draggable Quick IP Box & Position Slider
![Draggable Quick IP Box](docs/quick-ip-box.png)

### IP & Subnet Planner (Canonical Ordering, LAN/Shared Tags & Bulk Clear)
![IP and Subnet Planner Links Tab](docs/ip-planner-links.png)

### Structured Loopbacks & Per-Device Role Override
![Device Loopbacks Tab](docs/ip-planner-loopbacks.png)

### Auto-IP Schemes, Private LAN Prefix, `A−` / `A+` & Reset Positions
![Auto-IP and Display Controls](docs/ip-planner-auto.png)

### Ready-to-Paste Multi-Vendor CLI Config Generator
![CLI Config Generator Tab](docs/ip-planner-cli.png)

### VPCS & Linux Host Config (Automatic Shared LAN IP + Default Gateway)
![VPCS Default Gateway CLI Config](docs/ip-planner-cli-vpcs.png)

### One-Click GitHub & Website Publisher (Live Vector SVG Preview)
![Publish Lab to GitHub and Website Modal](docs/publish-modal.png)

---

## Install in 3 Easy Steps

Tested on **EVE-NG Community Edition 6.2.0-4** (Ubuntu).

### Step 1: Log in to your EVE-NG VM as `root`
Open SSH or your VM console so you see:
```text
root@eve-ng:~#
```

### Step 2: Run this ONE command
```bash
curl -fsSL https://raw.githubusercontent.com/anon-saurav27/anon-eve-studio/main/install.sh | sudo bash
```

What this command does:
- Saves a **safe backup** of your original EVE-NG web files at `/root/anon-eve-studio-backup-orig.tar.gz`.
- Downloads the tiny patch files (under 200 KB total) and tests them with `php -l` **before** changing anything.
- Applies the patch, fixes permissions, and reloads Apache.

### Step 3: Hard-refresh your browser
Open your EVE-NG lab and press **`Ctrl + Shift + R`** (Windows/Linux) or **`Cmd + Shift + R`** (Mac).

<details>
<summary><b>Alternative: Manual install using git clone</b></summary>

```bash
git clone https://github.com/anon-saurav27/anon-eve-studio.git
cd anon-eve-studio
sudo bash install.sh
```
</details>

---

## How to Use (Quick Beginner Guide)

| What you want to do | How to do it |
| --- | --- |
| **Connect a cable while router is ON** | Hover over the running router, drag the **green plug icon** to another router (or right-click → **Interfaces (Hot-Link)**), pick Ethernet ports, and click Save. |
| **Assign IPs automatically to all cables** | Click **`Auto-IP`** in the top-right bar. It fills every unlabeled link (example: `R1 ↔ R8` gets `18.1.1.0/24` with `.1` on R1 and `.8` on R8). |
| **Assign or change ONE cable's IP** | **Click** any **`+ IP`** pill, **green port badge**, or **cable line**. Type a subnet (like `10.1.1.0/30`), then press **`Enter`**. |
| **Move the IP box out of your way** | Grab the dark header bar (**`⋮⋮ R1 e0/2 ↔ R8 e0/0`**) and **drag it** anywhere on screen. |
| **Slide or drag a subnet label / loopback** | Grab any **subnet pill** or **loopback label** on the topology and **drag it 360°** anywhere. Or use the **Label Position** slider inside the IP box. Click **IP Planner → Auto-IP & Display → Reset Dragged Positions** to snap everything back. |
| **Clear IPs quickly** | In **IP Planner → Links & Subnets**, use the row **`×`** button, **`Clear Selected`**, **`Clear LAN / Switch IPs`**, or **`Clear All IPs`**. |
| **Change LAN prefix or override device role** | In **Auto-IP & Display**, pick **`192.168.x.0/24`**, **`10.x.0.0/24`**, or **`172.16.x.0/24`** (or skip LANs). In **Loopbacks**, change any node's **Role** dropdown (`Router` / `L2 Switch` / `Host / PC`). |
| **Make IP / port text bigger or smaller** | Click **`A+`** or **`A−`** in the top-right bar. |
| **Hide `+ IP` placeholders on empty cables** | Click the **`+ IP`** button in the top-right bar to toggle them on or off. |
| **Add Loopbacks (like `10.1.1.0/24` or `1.1.1.1/32`)** | Right-click a router → **Edit Loopbacks / LANs** (or open **IP Planner → Loopbacks**). Use **`3x /24`** or **`/32 ID`** buttons for one-click filling. |
| **Copy router CLI IP commands** | Right-click a router → **Copy IP CLI Config**, or open **IP Planner → CLI Config**. |
| **Upload lab to GitHub or your website** | Click **`Publish`** in the top-right bar → download ZIP, push directly to GitHub, or copy the `<iframe>` embed code. |

---

## How to Uninstall (Go Back to Original EVE-NG)

Run this one command on your EVE-NG VM anytime:

```bash
curl -fsSL https://raw.githubusercontent.com/anon-saurav27/anon-eve-studio/main/uninstall.sh | sudo bash
```

*(If you cloned the repo manually, run `sudo bash uninstall.sh` inside the folder.)*

Then press **`Ctrl + Shift + R`** in your browser. Your original EVE-NG files are restored from `/root/anon-eve-studio-backup-orig.tar.gz`.

---

## FAQ (For Beginners)

**Will this delete my labs or router configs?**
No. It never touches `/opt/unetlab/labs/` or `/opt/unetlab/addons/`. Your saved IP labels are stored inside each `.unl` file safely.

**Do I need to change my Cisco / Linux / Mikrotik images?**
No. It only updates the EVE-NG web UI and wrapper script.

**What if I open my lab on a normal (unpatched) EVE-NG server?**
Your lab still opens normally. Stock EVE-NG simply ignores the extra `<ipplan>` tag.

**Why can't I hot-connect Serial cables?**
Ethernet uses Linux TAP interfaces that can switch bridges live. Serial links in IOL are bound at startup, so stopping the node first prevents broken links.

**What if an EVE-NG update overwrites my patch?**
Just re-run the install command after updating EVE-NG.

---

## What's Inside This Repo

This repository contains **zero full EVE-NG source files** and **zero VM or router images**. It only ships original code plus small `.patch` diffs applied locally on your own EVE-NG Community VM:

```text
anon-eve-studio/
├── install.sh       # Auto-backup, patch check, php -l test, and install
├── uninstall.sh     # One-command restore back to stock EVE-NG
├── patches/         # Small unified diffs for EVE-NG Community (BSD-3-Clause)
├── src/             # Original anon-eve-studio PHP / JS / CSS files (MIT)
└── docs/            # Screenshots and demo GIF
```

---

## Disclaimer

This is an independent open-source add-on for **EVE-NG Community Edition**. It is not affiliated with, sponsored by, or endorsed by EVE-NG Ltd. It contains no EVE-NG Pro code, does not bypass any license or access control, and does not include any VM, router, or vendor software images.

## License

Original code in `src/`, `install.sh`, and `uninstall.sh` is licensed under the [MIT License](LICENSE). Diffs in `patches/` target EVE-NG Community Edition files distributed under BSD-3-Clause.

---

If this helped your CCNA / CCNP / CCIE / homelab workflow, consider leaving a ⭐ **Star** so more network engineers can find it!
