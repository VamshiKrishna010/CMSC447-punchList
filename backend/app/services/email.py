"""Outgoing email over SMTP with TLS (SRS 7.3.6). Without SMTP settings, mail is logged."""

import logging
import smtplib
import time
from dataclasses import dataclass
from email.message import EmailMessage

from ..config import get_settings

logger = logging.getLogger("punchlist.email")


@dataclass
class OutgoingEmail:
    to: str
    subject: str
    body: str


# Tests read this to assert what would have been sent.
outbox: list[OutgoingEmail] = []


def send_email(to: str, subject: str, body: str, retries: int = 3) -> bool:
    """Send one email, retrying with increasing delays (SRS 8.5.5). Returns True on success."""
    settings = get_settings()
    message = OutgoingEmail(to=to, subject=subject, body=body)
    if not settings.smtp_host:
        outbox.append(message)
        logger.info("Email to %s: %s\n%s", to, subject, body)
        return True
    email = EmailMessage()
    email["From"] = settings.smtp_from
    email["To"] = to
    email["Subject"] = subject
    email.set_content(body)
    for attempt in range(retries + 1):
        try:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
                smtp.starttls()
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password or "")
                smtp.send_message(email)
            return True
        except (OSError, smtplib.SMTPException) as error:
            if attempt == retries:
                logger.error("Email to %s failed permanently: %s", to, error)
                return False
            time.sleep(2**attempt)
    return False
