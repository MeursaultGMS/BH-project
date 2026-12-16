"""All settings come from environment variables, or from a .env file next to this file."""
import os
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env'))


def _flag(name, default='false'):
    return os.getenv(name, default).strip().lower() in ('1', 'true', 'yes', 'on')


DB_HOST = os.getenv('DB_HOST', '127.0.0.1')
DB_PORT = int(os.getenv('DB_PORT', '3306'))
DB_NAME = os.getenv('DB_NAME', '')
DB_USER = os.getenv('DB_USER', '')
DB_PASSWORD = os.getenv('DB_PASSWORD', '')

SECRET_KEY = os.getenv('SECRET_KEY', '')
COOKIE_SECURE = _flag('COOKIE_SECURE')
TRUST_PROXY = _flag('TRUST_PROXY')
SESSION_HOURS = int(os.getenv('SESSION_HOURS', '12'))
TIMEZONE = os.getenv('APP_TIMEZONE', 'Asia/Manila')
HOUSE = os.getenv('HOUSE_NAME', 'Sampaguita Boardinghouse')
PORT = int(os.getenv('PORT', '8000'))

SMTP_HOST = os.getenv('SMTP_HOST', '').strip()
SMTP_PORT = int(os.getenv('SMTP_PORT', '587'))
SMTP_USER = os.getenv('SMTP_USER', '').strip()
SMTP_PASSWORD = os.getenv('SMTP_PASSWORD', '')
SMTP_FROM = os.getenv('SMTP_FROM', '').strip() or SMTP_USER


