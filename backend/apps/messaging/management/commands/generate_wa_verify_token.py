from __future__ import annotations

import secrets

from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Generate a strong random WA_VERIFY_TOKEN (>= 32 chars) and print it once."

    def handle(self, *args, **options) -> None:
        token = secrets.token_urlsafe(36)
        self.stdout.write(token)
