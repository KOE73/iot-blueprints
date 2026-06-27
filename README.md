# IoT Blueprints 🛠️

[![ESPHome](https://img.shields.io/badge/ESPHome-Configurations-blue.svg)](https://esphome.io/)
[![ioBroker](https://img.shields.io/badge/ioBroker-Scripts_%26_Automations-3399cc.svg)](https://www.iobroker.net/)
[![Open Source Love](https://badges.frapsoft.com/os/v1/open-source.svg?v=103)](https://github.com/ellerbrock/open-source-badges/)

Здесь собраны проверенные конфигурации, схемы и скрипты для умного дома и IoT-устройств. Репозиторий создан для того, чтобы делиться рабочими наработками, которые можно легко адаптировать под свои нужды.

## 📂 Структура проекта

- **`/esphome`** — готовые `.yaml` конфигурации для различных ESP-устройств (датчики, реле, LED-ленты).
- **`/iobroker`** — полезные скрипты, настройки адаптеров и автоматизации для ioBroker.

## 🔒 Как использовать (Секреты)

В репозитории нет личных паролей и токенов. Все секретные данные вынесены в `secrets.yaml`.

Чтобы использовать конфигурации ESPHome:
1. Скопируйте файл `esphome/secrets.example.yaml`.
2. Переименуйте его в `secrets.yaml` (он добавлен в `.gitignore` и не будет отслеживаться Git).
3. Впишите свои реальные данные (Wi-Fi, пароли, API-ключи).

## 🚀 Вклад в проект

Буду рад вашим пулл-реквестам (Pull Requests) и идеям (Issues), если у вас есть интересные конфигурации, которыми вы хотите поделиться!
