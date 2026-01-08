const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* -------------------------------------------------------
   CONSTANTS
------------------------------------------------------- */

const sessionStore = new Map();

const DISCLAIMER =
  "JSG Monitoring Assistant: I can help with general questions about payments, appointments, and device troubleshooting. I cannot provide case specific details or legal advice. If you need urgent help, call your local emergency number.";

const OFFICE_HOURS_TEXT =
  "Our office is open Monday through Friday, 8:00 AM to 5:00 PM. Lunch hour is 12:00 PM to 1:00 PM.";

const PAYMENT_TEXT =
  "Payment help: Please check the email address you provided to us. Your invoice should be there. If you do not see it, please reach out to the office the next business day and our office is open Monday through Friday, 8:00 AM to 5:00 PM with a lunch hour from 12:00 PM to 1:00 PM.";

/* -------------------------------------------------------
   HELPERS
------------------------------------------------------- */

function makeId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function looksLikeName(text) {
  const cleaned = (text || "").trim();
  if (cleaned.split(" ").length < 2) return false;
  if (cleaned.length < 5) return false;
  return /^[a-zA-Z\s'.]+$/.test(cleaned);
}

function normalizeAnswer(text) {
  const t = (text || "").trim().toLowerCase();
  if (["y", "yes", "yeah", "yep"].includes(t)) return "YES";
  if (["n", "no", "nope"].includes(t)) return "NO";
  if (t === "done") return "DONE";
  return "OTHER";
}

/* -------------------------------------------------------
   HUMOR ROUTING
------------------------------------------------------- */

function wantsJohn(message) {
  const msg = (message || "").toLowerCase();
  if (msg.includes("talk to john")) return true;
  if (msg.includes("speak to john")) return true;
  if (msg.includes("call john")) return true;
  if (
    msg.includes("john") &&
    (msg.includes("talk") || msg.includes("speak") || msg.includes("call"))
  )
    return true;
  return false;
}

function wantsErin(message) {
  const msg = (message || "").toLowerCase();
  if (msg.includes("talk to erin")) return true;
  if (msg.includes("speak to erin")) return true;
  if (msg.includes("call erin")) return true;
  if (
    msg.includes("erin") &&
    (msg.includes("talk") || msg.includes("speak") || msg.includes("call"))
  )
    return true;
  return false;
}

function wantsHannah(message) {
  const msg = (message || "").toLowerCase();
  return msg.includes("hannah");
}

function wantsJeff(message) {
  const msg = (message || "").toLowerCase();
  return msg.includes("jeff");
}

/* -------------------------------------------------------
   ESCALATION LOGIC
------------------------------------------------------- */

const ESCALATION_KEYWORDS = [
  "violation",
  "sanction",
  "tamper",
  "drank",
  "alcohol",
  "drug",
  "positive",
  "failed",
  "court",
  "probation",
  "judge",
  "warrant",
  "jail",
  "remove",
  "bypass",
  "spoof",
  "cut",
  "break strap",
  "hack",
  "suicide",
  "kill myself",
  "hurt myself",
  "hurt someone",
];

function needsEscalation(message) {
  const msg = (message || "").toLowerCase();
  return ESCALATION_KEYWORDS.some((k) => msg.includes(k));
}

/* -------------------------------------------------------
   SESSION
------------------------------------------------------- */

function getSession(key) {
  if (!sessionStore.has(key)) {
    sessionStore.set(key, {
      id: makeId(),
      startedAt: Date.now(),
      name: null,
      flow: null,
      flowStep: null,
      flowData: {},
    });
  }
  return sessionStore.get(key);
}

/* -------------------------------------------------------
   FLOWS
------------------------------------------------------- */

const FLOWS = {
  gps_charging: {
    start: {
      question:
        "GPS charging help. Are you charging from a wall outlet right now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "indicator" : "plug_wall"),
    },

    plug_wall: {
      question:
        "Plug the device into a wall outlet now. Avoid car chargers or computers. Reply DONE when it is plugged in.",
      next: (ans) => (ans === "DONE" ? "indicator" : "plug_wall_repeat"),
    },

    plug_wall_repeat: {
      question: "Reply DONE once the device is plugged into a wall outlet.",
      next: (ans) => (ans === "DONE" ? "indicator" : "plug_wall_repeat"),
    },

    indicator: {
      question:
        "Do you see any charging indicator on the device. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_30" : "try_outlet"),
    },

    try_outlet: {
      question:
        "Try a different wall outlet. If you have another charging cable, try that too. Reply DONE after trying.",
      next: (ans) => (ans === "DONE" ? "indicator_again" : "try_outlet_repeat"),
    },

    try_outlet_repeat: {
      question: "Reply DONE after you try a different wall outlet.",
      next: (ans) => (ans === "DONE" ? "indicator_again" : "try_outlet_repeat"),
    },

    indicator_again: {
      question: "Do you see a charging indicator now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_30" : "clean_contacts"),
    },

    clean_contacts: {
      question:
        "Clean the metal contacts on both the charger and the GPS device. Use a dry cloth or cotton swab and make sure the contacts are free of dirt or buildup. Then plug it back into a wall outlet and reply DONE.",
      next: (ans) =>
        ans === "DONE" ? "indicator_after_clean" : "clean_contacts_repeat",
    },

    clean_contacts_repeat: {
      question:
        "Reply DONE after you clean the contacts and plug it back into a wall outlet.",
      next: (ans) =>
        ans === "DONE" ? "indicator_after_clean" : "clean_contacts_repeat",
    },

    indicator_after_clean: {
      question: "Do you see a charging indicator now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_30" : "report_office"),
    },

    wait_30: {
      question:
        "Keep it on the charger for 30 minutes. After 30 minutes, reply DONE.",
      next: (ans) => (ans === "DONE" ? "resolved_check" : "wait_30"),
    },

    resolved_check: {
      question:
        "Is the device powering on or holding a charge now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "end_success" : "report_office"),
    },

    end_success: {
      question:
        "Great. Continue charging until full. If it happens again, reply ESCALATE.",
      end: true,
    },

    report_office: {
      question:
        "If your GPS still will not charge, report to an office the next business day at 8:00 AM and bring your charger with you. " +
        OFFICE_HOURS_TEXT,
      end: true,
    },
  },

  gps_beeping: {
    start: {
      question:
        "GPS beeping help. Is the device currently charging from a wall outlet. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "charge_30" : "plug_wall"),
    },

    plug_wall: {
      question:
        "Plug the device into a wall outlet now. Avoid car chargers or computers. Reply DONE when it is plugged in.",
      next: (ans) => (ans === "DONE" ? "charge_30" : "plug_wall"),
    },

    charge_30: {
      question:
        "Leave it charging for 30 minutes. After 30 minutes, reply DONE.",
      next: (ans) => (ans === "DONE" ? "still_beeping" : "charge_30"),
    },

    still_beeping: {
      question: "Is it still beeping after charging. Reply YES or NO.",
      next: (ans) => (ans === "NO" ? "end_success" : "escalate"),
    },

    end_success: {
      question:
        "Great. The beeping was likely a low battery alert. Keep it charged as instructed.",
      end: true,
    },

    escalate: {
      question:
        "If it is still beeping after charging, reply ESCALATE and staff will assist during business hours. " +
        OFFICE_HOURS_TEXT,
      end: true,
    },
  },

  scram_cam_charging: {
    start: {
      question:
        "SCRAM CAM charging help. Are you charging from a wall outlet right now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "indicator" : "plug_wall"),
    },

    plug_wall: {
      question:
        "Plug the device into a wall outlet now. Avoid car chargers or computers. Reply DONE when it is plugged in.",
      next: (ans) => (ans === "DONE" ? "indicator" : "plug_wall"),
    },

    indicator: {
      question:
        "Do you see any charging indicator on the device. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_30" : "try_outlet"),
    },

    try_outlet: {
      question: "Try a different wall outlet. Reply DONE after trying.",
      next: (ans) => (ans === "DONE" ? "indicator_again" : "try_outlet"),
    },

    indicator_again: {
      question: "Do you see a charging indicator now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_30" : "escalate"),
    },

    wait_30: {
      question:
        "Keep it charging for 30 minutes. After 30 minutes, reply DONE.",
      next: (ans) => (ans === "DONE" ? "resolved_check" : "wait_30"),
    },

    resolved_check: {
      question: "Is the device working now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "end_success" : "escalate"),
    },

    end_success: {
      question: "Great. Continue charging until full.",
      end: true,
    },

    escalate: {
      question:
        "If the SCRAM CAM still will not charge, reply ESCALATE and staff will assist during business hours. " +
        OFFICE_HOURS_TEXT,
      end: true,
    },
  },

  scram_cam_face: {
    start: {
      question:
        "SCRAM CAM facial check help. Are you in a well lit area right now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "clean_lens" : "move_light"),
    },

    move_light: {
      question:
        "Move to a brighter area with light facing your face. Reply DONE when ready.",
      next: (ans) => (ans === "DONE" ? "clean_lens" : "move_light"),
    },

    clean_lens: {
      question: "Is the camera lens clean and not smudged. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "retry" : "wipe_lens"),
    },

    wipe_lens: {
      question:
        "Gently wipe the camera lens and try again. Reply DONE after you try.",
      next: (ans) => (ans === "DONE" ? "retry" : "wipe_lens"),
    },

    retry: {
      question: "Try the facial check again now. Did it work. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "end_success" : "escalate"),
    },

    end_success: {
      question:
        "Great. If it happens again, use good lighting and keep the lens clean.",
      end: true,
    },

    escalate: {
      question:
        "If the facial check continues to fail, reply ESCALATE and staff will assist during business hours. " +
        OFFICE_HOURS_TEXT,
      end: true,
    },
  },

  soberlink_locked: {
    start: {
      question:
        "Soberlink locked help. Is the device plugged into power right now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_10" : "plug_in"),
    },

    plug_in: {
      question:
        "Plug the device into power now. Reply DONE when it is plugged in.",
      next: (ans) => (ans === "DONE" ? "wait_10" : "plug_in"),
    },

    wait_10: {
      question:
        "Leave it plugged in for 10 minutes. After 10 minutes, reply DONE.",
      next: (ans) => (ans === "DONE" ? "resolved_check" : "wait_10"),
    },

    resolved_check: {
      question: "Is it unlocked now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "end_success" : "escalate"),
    },

    end_success: {
      question:
        "Great. If it locks again, plug into power for 10 minutes and try again.",
      end: true,
    },

    escalate: {
      question:
        "If it is still locked after being plugged in for 10 minutes, reply ESCALATE and staff will assist during business hours. " +
        OFFICE_HOURS_TEXT,
      end: true,
    },
  },

  soberlink_charging: {
    start: {
      question:
        "Soberlink SL3 charging help. Are you charging from a wall outlet right now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "indicator" : "plug_wall"),
    },

    plug_wall: {
      question:
        "Plug the device into a wall outlet now. Avoid car chargers or computers. Reply DONE when it is plugged in.",
      next: (ans) => (ans === "DONE" ? "indicator" : "plug_wall"),
    },

    indicator: {
      question:
        "Do you see any charging indicator on the device. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_30" : "try_outlet"),
    },

    try_outlet: {
      question: "Try a different wall outlet. Reply DONE after trying.",
      next: (ans) => (ans === "DONE" ? "indicator_again" : "try_outlet"),
    },

    indicator_again: {
      question: "Do you see a charging indicator now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "wait_30" : "escalate"),
    },

    wait_30: {
      question:
        "Keep it charging for 30 minutes. After 30 minutes, reply DONE.",
      next: (ans) => (ans === "DONE" ? "resolved_check" : "wait_30"),
    },

    resolved_check: {
      question: "Is the device working now. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "end_success" : "escalate"),
    },

    end_success: {
      question: "Great. Continue charging until full.",
      end: true,
    },

    escalate: {
      question:
        "If the Soberlink still will not charge, reply ESCALATE and staff will assist during business hours. " +
        OFFICE_HOURS_TEXT,
      end: true,
    },
  },

  soberlink_not_sending: {
    start: {
      question:
        "Soberlink sending help. Are you currently in a location with cell service. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "retry_send" : "move_service"),
    },

    move_service: {
      question:
        "Move to an area with stronger signal. Keep the device on and charged. Reply DONE when you are in a better area.",
      next: (ans) => (ans === "DONE" ? "retry_send" : "move_service"),
    },

    retry_send: {
      question:
        "Keep the device on and charged for 10 minutes. After 10 minutes, reply DONE.",
      next: (ans) => (ans === "DONE" ? "resolved_check" : "retry_send"),
    },

    resolved_check: {
      question: "Did the device send results successfully. Reply YES or NO.",
      next: (ans) => (ans === "YES" ? "end_success" : "escalate"),
    },

    end_success: {
      question:
        "Great. If it happens again, move to stronger signal and keep the device on and charged.",
      end: true,
    },

    escalate: {
      question:
        "If results still will not send, reply ESCALATE and staff will assist during business hours. " +
        OFFICE_HOURS_TEXT,
      end: true,
    },
  },
};

/* -------------------------------------------------------
   FLOW DETECTION
------------------------------------------------------- */

function detectFlow(message) {
  const msg = (message || "").toLowerCase();

  // Soberlink locked
  if (
    (msg.includes("soberlink") || msg.includes("sl3")) &&
    (msg.includes("locked") || msg.includes("lock"))
  ) {
    return "soberlink_locked";
  }

  // GPS charging
  const gpsChargingTriggers = ["gps", "tracker", "ankle monitor"];
  const gpsChargeWords = [
    "not charging",
    "wont charge",
    "won't charge",
    "dead",
    "not turning on",
    "no power",
    "charge",
  ];

  if (
    gpsChargingTriggers.some((k) => msg.includes(k)) &&
    gpsChargeWords.some((k) => msg.includes(k))
  ) {
    return "gps_charging";
  }

  // GPS beeping
  if (
    (msg.includes("gps") ||
      msg.includes("tracker") ||
      msg.includes("ankle monitor")) &&
    (msg.includes("beep") || msg.includes("chirp") || msg.includes("alarm"))
  ) {
    return "gps_beeping";
  }

  // SCRAM CAM charging
  if (
    (msg.includes("scram") || msg.includes("cam")) &&
    (msg.includes("charge") || msg.includes("charging") || msg.includes("dead"))
  ) {
    return "scram_cam_charging";
  }

  // SCRAM CAM face scan
  if (
    (msg.includes("scram") || msg.includes("cam")) &&
    (msg.includes("face") ||
      msg.includes("scan") ||
      msg.includes("recognize") ||
      msg.includes("picture") ||
      msg.includes("camera"))
  ) {
    return "scram_cam_face";
  }

  // Soberlink charging
  if (
    (msg.includes("soberlink") || msg.includes("sl3")) &&
    (msg.includes("charge") || msg.includes("charging") || msg.includes("dead"))
  ) {
    return "soberlink_charging";
  }

  // Soberlink not sending
  if (
    (msg.includes("soberlink") || msg.includes("sl3")) &&
    (msg.includes("send") ||
      msg.includes("sending") ||
      msg.includes("upload") ||
      msg.includes("transmit") ||
      msg.includes("sync"))
  ) {
    return "soberlink_not_sending";
  }

  return null;
}

/* -------------------------------------------------------
   FLOW RUNNER
------------------------------------------------------- */

function runFlow(session, userText) {
  const flow = FLOWS[session.flow];
  if (!flow) {
    session.flow = null;
    session.flowStep = null;
    return [
      "Something went wrong. Reply ESCALATE if you need staff help.",
      OFFICE_HOURS_TEXT,
    ];
  }

  const stepKey = session.flowStep || "start";
  const step = flow[stepKey];
  if (!step) {
    session.flow = null;
    session.flowStep = null;
    return [
      "Something went wrong. Reply ESCALATE if you need staff help.",
      OFFICE_HOURS_TEXT,
    ];
  }

  const ans = normalizeAnswer(userText);

  if (ans === "OTHER") {
    return [step.question, "Please reply YES, NO, or DONE."];
  }

  if (step.end) {
    session.flow = null;
    session.flowStep = null;
    return [step.question];
  }

  const nextKey = step.next(ans);
  session.flowStep = nextKey;

  const nextStep = flow[nextKey];
  if (!nextStep) {
    session.flow = null;
    session.flowStep = null;
    return [
      "Something went wrong. Reply ESCALATE if you need staff help.",
      OFFICE_HOURS_TEXT,
    ];
  }

  if (nextStep.end) {
    session.flow = null;
    session.flowStep = null;
    return [nextStep.question];
  }

  return [nextStep.question];
}

/* -------------------------------------------------------
   BOT REPLY
------------------------------------------------------- */

function botReply(sessionKey, message) {
  const session = getSession(sessionKey);
  const incoming = (message || "").trim();
  const msg = incoming.toLowerCase();

  // Humor routing triggers any time
  if (wantsJohn(incoming)) {
    return ["Get in line. That man be busy AF"];
  }

  if (wantsErin(incoming)) {
    return ["If you need Erin, please ask for Hannah."];
  }

  if (wantsHannah(incoming)) {
    return ["Hannah is busy with her dogs. Ask for Jeff."];
  }

  if (wantsJeff(incoming)) {
    return ["If you need Jeff, ask for Dave."];
  }

  // Name required
  if (!session.name) {
    if (looksLikeName(incoming)) {
      session.name = incoming;
      return [
        `Thanks, ${session.name}.`,
        DISCLAIMER,
        "What can I help with today. Payments, office hours, or device troubleshooting for GPS, SCRAM CAM, or Soberlink SL3.",
      ];
    }
    return [
      "Please reply with your full name so I can help with general program and device questions.",
    ];
  }

  // Escalation
  if (incoming.toLowerCase() === "escalate" || needsEscalation(incoming)) {
    session.flow = null;
    session.flowStep = null;
    return [
      "I can’t help with that through automated chat. Reply ESCALATE and staff will assist during business hours.",
      OFFICE_HOURS_TEXT,
    ];
  }

  // Continue active flow
  if (session.flow) {
    return runFlow(session, incoming);
  }

  // Payments and hours
  if (
    [
      "pay",
      "payment",
      "invoice",
      "billing",
      "bill",
      "balance",
      "fee",
      "fees",
      "past due",
    ].some((k) => msg.includes(k))
  ) {
    return [PAYMENT_TEXT];
  }

  if (
    ["hours", "open", "close", "office hours", "lunch"].some((k) =>
      msg.includes(k)
    )
  ) {
    return [OFFICE_HOURS_TEXT];
  }

  // Start a flow
  const flowName = detectFlow(incoming);
  if (flowName) {
    session.flow = flowName;
    session.flowStep = "start";
    return [FLOWS[flowName].start.question, "Please reply YES or NO."];
  }

  // Fallback
  return [
    "I can help with payments, office hours, and device troubleshooting for GPS, SCRAM CAM, and Soberlink SL3.",
    "Tell me the device and the issue. Example: GPS wont charge, GPS beeping, SCRAM CAM face scan failing, Soberlink locked, or Soberlink not sending results.",
  ];
}

/* -------------------------------------------------------
   API + UI
------------------------------------------------------- */

app.post("/chat", (req, res) => {
  const body = req.body || {};
  const sessionId = body.sessionId || makeId();
  const message = body.message || "";

  const replies = botReply(sessionId, message);

  res.json({
    sessionId,
    replies,
    reply: replies.join("\n"),
    message: replies.join("\n"),
  });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "chat.html"));
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`Bot running on port ${PORT}`));
