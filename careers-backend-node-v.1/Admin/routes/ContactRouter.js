const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const Contact = require('../models/ContactModel');
const { validateEmail, validatePersonName } = require('../../utils/emailValidator');

const INQUIRY_LABELS = {
  WHAT_IS_NAAVI: "What is Naavi and how does it work?",
  PATHWAY_ENGINE: "How does the AI Pathway Engine generate my path?",
  SKILL_GAP: "How does Naavi help bridge my skill gap?",
  MENTOR_CONNECT: "How can I connect with mentors on Naavi?",
  NAAVIVERSE: "What is the Naaviverse ecosystem?",
  CAREER_PATHS: "Can Naavi help me switch careers or industries?",
  INSTITUTIONS: "How can my institution partner with Naavi?",
  DEMO: "I'd like to request a product demo",
  PARTNERSHIP: "Explore a partnership opportunity",
  OTHER: "Something else",
  OTHERS: "Something else",
  GROUND: "Ground Level Inquiry",
  DEFENCE: "Defence Career Pathways",
};

const resolveQuestion = (data) => {
  if (data.question && data.question.trim()) return data.question.trim();
  if (data.inquiryType && INQUIRY_LABELS[data.inquiryType]) return INQUIRY_LABELS[data.inquiryType];
  if (data.product && INQUIRY_LABELS[data.product]) return INQUIRY_LABELS[data.product];
  return data.inquiryType || data.product || "General Inquiry";
};

// POST — save message
router.post('/', async (req, res) => {
  try {
    const rawEmail = req.body.email;
    const rawFullName = req.body.fullName || req.body.name || "Anonymous";
    const rawMobile = req.body.mobile || req.body.phone || "";
    const rawMessage = req.body.message || "";
    const rawProduct = req.body.product || req.body.inquiryType || "OTHER";
    const rawInquiryType = req.body.inquiryType || req.body.product || "OTHER";
    const rawSource = req.body.source || "Landing Page";

    if (!rawEmail) {
      return res.status(400).json({ message: "Email is required" });
    }

    const validation = validateEmail(rawEmail);
    if (!validation.isValid) {
      return res.status(400).json({ message: validation.message });
    }

    const nameValidation = validatePersonName(rawFullName, "Full name");
    const cleanName = nameValidation.isValid ? nameValidation.cleanName : rawFullName.trim();

    const resolvedQ = resolveQuestion({
      question: req.body.question,
      inquiryType: rawInquiryType,
      product: rawProduct,
    });

    const newContact = await Contact.create({
      fullName: cleanName,
      email: validation.cleanEmail,
      mobile: rawMobile.trim(),
      message: rawMessage.trim(),
      product: rawProduct,
      inquiryType: rawInquiryType,
      question: resolvedQ,
      source: rawSource,
      status: req.body.status || 'Pending',
      replies: [],
    });

    res.status(201).json({ message: "Message saved successfully", contact: newContact });
  } catch (err) {
    console.error("Error saving contact message:", err);
    res.status(500).json({ message: "Error saving message" });
  }
});

// GET — fetch all contacts
router.get('/', async (req, res) => {
  try {
    const contacts = await Contact.find().sort({ createdAt: -1 }).lean();

    // Normalize legacy entries to ensure question & status are populated
    const normalized = contacts.map(c => {
      const q = c.question || INQUIRY_LABELS[c.product] || INQUIRY_LABELS[c.inquiryType] || c.product || c.inquiryType || "General Inquiry";
      const s = c.status || ((c.replies && c.replies.length > 0) || c.reply ? 'Replied' : 'Pending');
      return {
        ...c,
        question: q,
        inquiryType: c.inquiryType || c.product || "OTHER",
        status: s,
        replies: c.replies || [],
      };
    });

    res.json(normalized);
  } catch (err) {
    console.error("Error fetching contacts:", err);
    res.status(500).json({ message: "Error fetching contacts" });
  }
});

// GET /count
router.get('/count', async (req, res) => {
  try {
    const count = await Contact.countDocuments();
    res.set('Cache-Control', 'no-store');
    res.status(200).json({ count });
  } catch (err) {
    res.status(500).json({ message: "Error fetching count" });
  }
});

// GET /:id — fetch single enquiry
router.get('/:id', async (req, res) => {
  try {
    const contact = await Contact.findById(req.params.id).lean();
    if (!contact) {
      return res.status(404).json({ message: "Enquiry not found" });
    }
    const q = contact.question || INQUIRY_LABELS[contact.product] || INQUIRY_LABELS[contact.inquiryType] || contact.product || "General Inquiry";
    const s = contact.status || ((contact.replies && contact.replies.length > 0) || contact.reply ? 'Replied' : 'Pending');
    res.json({
      ...contact,
      question: q,
      inquiryType: contact.inquiryType || contact.product || "OTHER",
      status: s,
      replies: contact.replies || [],
    });
  } catch (err) {
    res.status(500).json({ message: "Error retrieving enquiry" });
  }
});

// POST /:id/reply — Admin replies to user enquiry
router.post('/:id/reply', async (req, res) => {
  try {
    const { id } = req.params;
    const { message, repliedBy = 'Admin', status = 'Replied' } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ message: "Reply message cannot be empty" });
    }

    const contact = await Contact.findById(id);
    if (!contact) {
      return res.status(404).json({ message: "Enquiry not found" });
    }

    const newReply = {
      message: message.trim(),
      repliedBy: repliedBy || 'Admin',
      repliedAt: new Date(),
    };

    contact.replies.push(newReply);
    contact.reply = newReply.message;
    contact.repliedAt = newReply.repliedAt;
    contact.repliedBy = newReply.repliedBy;
    contact.status = status || 'Replied';

    if (!contact.question) {
      contact.question = resolveQuestion(contact);
    }

    await contact.save();

    // Attempt email notification with Naaviverse logo header like other emails
    try {
      const nodemailer = require('nodemailer');
      const inquiryQuestion = contact.question || "your inquiry";
      const subject = `Response to your inquiry: ${contact.question || "Naavi Support"}`;
      const text = `Hello ${contact.fullName},\n\nThank you for reaching out to Naavi.\n\nHere is our response to your inquiry regarding "${inquiryQuestion}":\n\n${newReply.message}\n\nBest regards,\nNaavi Team`;

      const formattedReplyMessage = String(newReply.message || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br/>');

      const mailBody = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8F9FB; font-family: 'Poppins', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8F9FB; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 520px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.05); border: 1px solid #EAE6DF;">
          
          <!-- LIGHT HEADER WITH LOGO -->
          <tr>
            <td style="background-color: #ffffff; padding: 24px 24px 16px; text-align: center; border-bottom: 1px solid #EBE5D8;">
              <img src="cid:naavi_logo" alt="Naaviverse" style="max-height: 44px; width: auto; max-width: 210px; display: block; margin: 0 auto 6px auto;" />
              <div style="color: #64748B; font-size: 10px; font-weight: 700; letter-spacing: 2.5px; text-transform: uppercase;">
                NAAVIVERSE SUPPORT
              </div>
            </td>
          </tr>

          <!-- BODY CONTAINER -->
          <tr>
            <td style="padding: 28px 28px 20px; background-color: #ffffff;">
              <div style="display: inline-block; background-color: #E6F7F5; border-radius: 20px; padding: 5px 14px; margin-bottom: 14px;">
                <span style="color: #0D6E63; font-size: 11.5px; font-weight: 700; letter-spacing: 0.5px;">SUPPORT RESPONSE</span>
              </div>

              <h1 style="margin: 0 0 14px 0; color: #0A192F; font-family: 'Poppins', sans-serif; font-size: 21px; font-weight: 600; line-height: 1.3;">
                Response to Your Inquiry
              </h1>

              <p style="margin: 0 0 14px 0; color: #4A5568; font-size: 14px; line-height: 1.55;">
                Hello <strong>${contact.fullName || 'there'}</strong>,
              </p>

              <p style="margin: 0 0 16px 0; color: #4A5568; font-size: 13.5px; line-height: 1.55;">
                Thank you for reaching out to Naavi. Here is our response to your inquiry regarding <em>"${inquiryQuestion}"</em>:
              </p>

              <!-- RESPONSE MESSAGE CARD -->
              <div style="background-color: #F7F4EE; border: 1px solid #EBE5D8; border-left: 4px solid #0D6E63; border-radius: 8px; padding: 18px 20px; margin-bottom: 22px;">
                <div style="color: #8C8275; font-size: 10px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; margin-bottom: 8px;">
                  MESSAGE FROM SUPPORT
                </div>
                <div style="color: #1E293B; font-size: 14px; line-height: 1.6; white-space: pre-wrap;">${formattedReplyMessage}</div>
              </div>

              <p style="margin: 0 0 4px 0; color: #4A5568; font-size: 13.5px; line-height: 1.55;">
                Best regards,
              </p>
              <p style="margin: 0; color: #0A192F; font-size: 14px; font-weight: 600;">
                Naavi Team
              </p>
            </td>
          </tr>

          <!-- BOTTOM FOOTER -->
          <tr>
            <td style="background-color: #F7F4EE; padding: 16px 20px; text-align: center; border-top: 1px solid #EBE5D8;">
              <p style="margin: 0 0 4px 0; color: #8C8275; font-size: 11.5px; font-weight: 600;">
                Naaviverse Platform
              </p>
              <p style="margin: 0; color: #94A3B8; font-size: 11px;">
                Have further questions? Reach us anytime at <a href="mailto:support@naaviverse.com" style="color: #0D6E63; text-decoration: underline;">support@naaviverse.com</a>.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const naaviLogoPath = path.join(__dirname, '../../utils/naavi_final_logo2.png');
      const attachments = fs.existsSync(naaviLogoPath)
        ? [
            {
              filename: 'naavi_logo.png',
              path: naaviLogoPath,
              cid: 'naavi_logo',
            },
          ]
        : [];

      const emailUser = process.env.EMAIL_SERVICE_USER || process.env.BREVO_USER;
      const emailPass = process.env.EMAIL_SERVICE_PASS || process.env.BREVO_API_KEY;

      let emailSent = false;

      // 1. Send via primary configured SMTP transporter (Gmail or Brevo)
      if (emailUser && emailPass) {
        try {
          const isBrevo = (emailUser && emailUser.includes('brevo')) || (process.env.BREVO_API_KEY && emailPass === process.env.BREVO_API_KEY);
          const transporter = nodemailer.createTransport(
            isBrevo
              ? {
                  host: 'smtp-relay.brevo.com',
                  port: 587,
                  secure: false,
                  auth: { user: emailUser, pass: emailPass },
                }
              : {
                  service: 'gmail',
                  auth: { user: emailUser, pass: emailPass },
                }
          );

          await transporter.sendMail({
            from: `"Naavi Support" <${emailUser}>`,
            to: contact.email,
            subject,
            text,
            html: mailBody,
            attachments,
          });
          emailSent = true;
        } catch (smtpErr) {
          console.warn("Direct SMTP delivery failed, falling back to sendNotificationMail:", smtpErr.message);
        }
      }

      // 2. Fallback to unified sendNotificationMail if not sent yet
      if (!emailSent) {
        const { sendNotificationMail } = require('../../middlewares/verifySignUp');
        if (typeof sendNotificationMail === 'function') {
          await sendNotificationMail(contact.email, subject, mailBody, attachments);
        }
      }
    } catch (e) {
      console.log("Email notification error:", e.message);
    }

    res.status(200).json({
      message: "Reply sent successfully",
      contact,
    });
  } catch (err) {
    console.error("Error replying to enquiry:", err);
    res.status(500).json({ message: "Error sending reply" });
  }
});

// PATCH /:id/status — update status
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['Pending', 'Replied', 'Resolved'].includes(status)) {
      return res.status(400).json({ message: "Invalid status value. Must be Pending, Replied, or Resolved." });
    }

    const contact = await Contact.findByIdAndUpdate(
      id,
      { $set: { status } },
      { new: true }
    );

    if (!contact) {
      return res.status(404).json({ message: "Enquiry not found" });
    }

    res.status(200).json({ message: "Status updated successfully", contact });
  } catch (err) {
    console.error("Error updating status:", err);
    res.status(500).json({ message: "Error updating status" });
  }
});

// PUT /:id/status (for compatibility)
router.put('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['Pending', 'Replied', 'Resolved'].includes(status)) {
      return res.status(400).json({ message: "Invalid status value" });
    }

    const contact = await Contact.findByIdAndUpdate(
      id,
      { $set: { status } },
      { new: true }
    );

    if (!contact) {
      return res.status(404).json({ message: "Enquiry not found" });
    }

    res.status(200).json({ message: "Status updated successfully", contact });
  } catch (err) {
    res.status(500).json({ message: "Error updating status" });
  }
});

// DELETE /:id — delete enquiry
router.delete('/:id', async (req, res) => {
  try {
    const contact = await Contact.findByIdAndDelete(req.params.id);
    if (!contact) {
      return res.status(404).json({ message: "Enquiry not found" });
    }
    res.json({ message: "Enquiry deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: "Error deleting enquiry" });
  }
});

module.exports = router;
