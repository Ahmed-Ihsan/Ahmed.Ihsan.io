export const profile = {
  name: "Ahmed Ihsan",
  arabicName: "أحمد إحسان",
  email: "demha1245@gmail.com",
  github: "https://github.com/Ahmed-Ihsan",
  linkedin: "https://linkedin.com/in/ahmed-ihsan-690a82201",
  kaggle: "https://www.kaggle.com/ahmedihsan",
  location: "Baghdad, Iraq",
};

export interface Project {
  name: string;
  group: ProjectGroup;
  status: string;
  summary: string;
  details: string;
  stack: string[];
  /** Empty when the repository is private. */
  href: string;
}

export const projectGroups = [
  "Network security",
  "Application security and AI",
  "Business systems",
  "Vision and interactive",
] as const;

export type ProjectGroup = (typeof projectGroups)[number];

export const projects: Project[] = [
  {
    name: "mini-NIDS",
    group: "Network security",
    status: "Active development",
    summary: "A local network intrusion detection system focused on flow-level anomaly detection and operational reliability.",
    details: "Captures or replays network traffic, extracts flow features and evaluates multiple statistical detectors. Current engineering priorities include false-alarm control, robustness to changing traffic and reproducible evaluation.",
    stack: ["Python", "NumPy", "scikit-learn", "Scapy", "Linux"],
    href: "https://github.com/Ahmed-Ihsan/mini-NIDS",
  },
  {
    name: "HybridIDS",
    group: "Network security",
    status: "Research prototype",
    summary: "A two-stage intrusion-detection research system combining known-traffic classification with anomaly detection.",
    details: "Explores a supervised first stage and an anomaly-oriented second stage for traffic that is uncertain or outside known classes. Research results are protocol-dependent and are not presented here as production performance.",
    stack: ["Python", "XGBoost", "PyTorch", "scikit-learn", "SHAP"],
    href: "",
  },
  {
    name: "WebTesterV7",
    group: "Application security and AI",
    status: "Engineering project",
    summary: "A defensive web security assessment pipeline with risk-oriented finding triage.",
    details: "The project brings together reconnaissance and checks for common web application risks, with consent gates, target allow-listing, audit logging and structured reporting. Its ML-assisted ranking component is experimental.",
    stack: ["Python", "XGBoost", "SHAP", "Docker", "GitHub Actions"],
    href: "",
  },
  {
    name: "LTar",
    group: "Application security and AI",
    status: "Engineering project",
    summary: "An offline Arabic–English legal translation workflow for Iraqi legal material.",
    details: "Uses a Translator and Auditor agent workflow, retrieval over a legal corpus and a deterministic glossary pass. Designed to keep document processing local rather than sending source material to a hosted service.",
    stack: ["Python", "LangGraph", "ChromaDB", "Ollama"],
    href: "",
  },
  {
    name: "Project Management MVP",
    group: "Business systems",
    status: "MVP",
    summary: "An Arabic-first task and team management application.",
    details: "Includes task boards, organisation invitations, role-based access and offline-oriented workflows, with end-to-end testing.",
    stack: ["NestJS", "Prisma", "React", "Playwright"],
    href: "https://github.com/Ahmed-Ihsan/project-management-MVP",
  },
  {
    name: "Dental Clinic System",
    group: "Business systems",
    status: "Engineering project",
    summary: "An Arabic right-to-left clinic management application.",
    details: "Covers patient records, appointments, treatments, billing, payroll and instalment workflows, with role-based access.",
    stack: ["Flask", "React"],
    href: "",
  },
  {
    name: "Pharmacy Management System",
    group: "Business systems",
    status: "Engineering project",
    summary: "A pharmacy workflow for medicine catalogues, inventory and point of sale.",
    details: "Models generic and brand medicines, ATC classifications, inventory and sales workflows.",
    stack: ["FastAPI", "SQLAlchemy", "React"],
    href: "",
  },
  {
    name: "Inventory & Instalments",
    group: "Business systems",
    status: "Engineering project",
    summary: "An inventory and instalment-sales application.",
    details: "Combines stock management and instalment sales with barcode and QR scanning, and containerized delivery.",
    stack: ["FastAPI", "React", "Docker"],
    href: "",
  },
  {
    name: "Botnet Traffic Classifier",
    group: "Network security",
    status: "Applied ML project",
    summary: "A network traffic classifier for IoT botnet-related traffic.",
    details: "Combines traffic classification with a REST API and a live WebSocket stream; a local language model can turn flow statistics into incident summaries.",
    stack: ["TensorFlow", "FastAPI", "Ollama"],
    href: "",
  },
  {
    name: "Photo Forgery Detection",
    group: "Vision and interactive",
    status: "Applied CV project",
    summary: "A copy-move image forgery detection prototype.",
    details: "Uses local feature matching, including SIFT and ORB, to identify regions that may have been copied and pasted within an image.",
    stack: ["Python", "OpenCV"],
    href: "",
  },
  {
    name: "Space Combat Game",
    group: "Vision and interactive",
    status: "Engineering project",
    summary: "A 3D browser-based space combat game with procedurally generated voxel planets.",
    details: "Explores real-time 3D rendering and multiplayer communication through a WebSocket server.",
    stack: ["TypeScript", "React Three Fiber", "WebSockets"],
    href: "",
  },
  {
    name: "DeskPilot",
    group: "Application security and AI",
    status: "Alpha",
    summary: "A desktop assistant for Linux that sees the screen, hears you and answers, using only local models.",
    details: "Runs on GNOME and Wayland through Ollama, so nothing leaves the machine. Agent mode can click and type, and asks for approval at every step.",
    stack: ["Python", "Ollama", "GStreamer", "Wayland"],
    href: "https://github.com/Ahmed-Ihsan/deskpilot",
  },
];

export const research = [
  {
    title: "False positives in network anomaly detection",
    area: "Network security, anomaly detection",
    status: "Ongoing investigation",
    summary: "Investigating how traffic aggregation, background activity and representation granularity affect detection quality and false-alarm rates.",
    question: "Can a more informative traffic representation recover small attack signals without creating unacceptable false alarms?",
  },
  {
    title: "Graph-based models versus tabular baselines",
    area: "Machine learning, model evaluation",
    status: "Comparative evaluation",
    summary: "A comparative evaluation of graph-based architectures against a strong XGBoost baseline across multiple graph representations.",
    question: "Do graph representations provide measurable gains over a well-tuned tabular baseline under the same evaluation protocol?",
  },
  {
    title: "Model behaviour under changing network conditions",
    area: "NIDS, robustness",
    status: "Research direction",
    summary: "Examining detector stability when traffic composition changes and when hosts carry substantially different levels of background activity.",
    question: "Which failure modes come from the model, and which are introduced earlier by traffic collection and aggregation?",
  },
];

export const experience = [
  {
    period: "2026 – present",
    role: "Software Engineer, AI Security and Full-Stack Systems",
    points: [
      "Developing network intrusion detection, application security and offline AI workflows.",
      "Building full-stack business applications with role-based access, database-backed workflows and automated testing.",
    ],
  },
  {
    period: "2025",
    role: "Machine Learning Engineer, Network Security",
    points: [
      "Developed an IoT botnet traffic classification workflow and local-LLM incident reporting.",
      "Worked on network and host intrusion detection using statistical, sequence and deep-learning approaches, enriched with security context.",
    ],
  },
  {
    period: "2023 – 2024",
    role: "Security Technology Specialist",
    points: [
      "Worked with SIEM and the ELK Stack for log analysis and visualisation.",
      "Prototyped AI-based threat detection and developed skills in data engineering and deep learning.",
    ],
  },
  {
    period: "2021 – 2023",
    role: "Project Management",
    points: [
      "Project management work with the Institute of Studies and Strategic Planning.",
    ],
  },
  {
    period: "2020 – present",
    role: "Data Analyst and AI Specialist, freelance and contract",
    points: [
      "Data analysis and machine learning work including feature engineering, exploratory analysis and predictive modelling.",
    ],
  },
  {
    period: "2019 – 2020",
    role: "Web Applications and Computer Vision Developer",
    points: [
      "Developed web applications using Flask, Django and Node.js, alongside computer-vision prototypes.",
    ],
  },
  {
    period: "2018 – 2019",
    role: "Internet of Things Developer",
    points: [
      "Built Arduino- and ESP-based prototypes, connected-device dashboards and robotics projects.",
    ],
  },
];

export const skillGroups = [
  { title: "Security engineering", items: "Network intrusion detection, flow feature engineering, Scapy, PyShark, Suricata, Zeek, OWASP testing, Nmap, Nuclei, OWASP ZAP, ELK, OpenSearch, MITRE ATT&CK, JA3, YARA" },
  { title: "Machine learning", items: "scikit-learn, XGBoost, TensorFlow, Keras, PyTorch, SHAP, LIME, Optuna, anomaly detection, autoencoders, computer vision, OpenCV, YOLO" },
  { title: "AI agents and retrieval", items: "LangGraph, Ollama, retrieval-augmented generation, ChromaDB, multi-agent workflows" },
  { title: "Backend and data", items: "Python, FastAPI, Flask, NestJS, Django, SQLAlchemy, Prisma, PostgreSQL, SQLite, REST APIs, JWT, role-based access, WebSockets" },
  { title: "Frontend", items: "JavaScript, TypeScript, React, Vite, Tailwind CSS, Arabic RTL interfaces, Three.js, React Three Fiber" },
  { title: "Delivery and operations", items: "Git, Docker, nginx, GitHub Actions, systemd, pytest, Vitest, Playwright, ruff, mypy" },
  { title: "IoT and hardware", items: "Arduino, ESP32, ESP8266, MQTT, Bluetooth, GPS, GSM, RFID, Raspberry Pi" },
  { title: "Programming languages", items: "Python, C, C++, C#, JavaScript, TypeScript, SQL, Java" },
];

export const education = [
  { title: "B.Sc. Computer Technology Engineering", detail: "Al-Hikma University College, Baghdad. Network and Communication Engineering track." },
  { title: "Professional learning", detail: "Training in data engineering, deep learning with TensorFlow, SIEM / ELK, React frontend and API development, and system management engineering. Training of Trainers (TOT)." },
  { title: "Kaggle", detail: "Kaggle Notebooks Expert profile with competition and notebook activity." },
  { title: "Languages", detail: "Arabic (native); English (intermediate)." },
];

/** The six projects met inside the ziggurat. Each one hangs there as an object from ancient Mesopotamia that did a related job. */
export const showcase = [
  { project: "mini-NIDS", caption: "A city gate. All traffic passes one point, so the unusual stands out.", file: "gatehouse", hasCore: true, turn: -0.5, tilt: 0.2, size: 1 },
  { project: "HybridIDS", caption: "Double walls, as in Babylon. What slips past the first meets the second.", file: "double-wall", hasCore: true, turn: 0.1, tilt: 0.62, size: 1.08 },
  { project: "WebTesterV7", caption: "A cylinder seal. Rolled over wet clay, it showed whether a door had been opened.", file: "seal", hasCore: false, turn: 0.5, tilt: 0.14, size: 1.12 },
  { project: "LTar", caption: "A law stele. This one carries a legal glossary, English on the left and Arabic on the right.", file: "stele", hasCore: false, turn: -0.42, tilt: 0.02, size: 1.16 },
  { project: "DeskPilot", caption: "An eye idol, after those found at Tell Brak. It sees the screen and keeps it to itself.", file: "idol", hasCore: false, turn: 0.42, tilt: 0.02, size: 1.2 },
  { project: "Project Management MVP", caption: "A clay tablet. Early writing kept lists like this one: tasks, people and what was still owed.", file: "tablet", hasCore: false, turn: -0.4, tilt: -0.08, size: 1.2 },
];
