# Project-Scoped Rules for iot-sandbox

Welcome to the `iot-sandbox` workspace. This project contains configurations and setups for IoT devices and home automation, utilizing technologies such as **ESPHome** and **ioBroker**.

## General Rules
- Always verify configurations before deployment.
- Maintain consistent naming conventions across ESPHome nodes and ioBroker objects.
- Keep documentation up to date for any new devices added to the network.

## ESPHome Specifics
- Ensure YAML files are properly formatted.
- Avoid committing secrets (like Wi-Fi passwords and API keys) directly in plain text if possible (use `secrets.yaml`).

## ioBroker Specifics
- Organize scripts and adapters logically.
- Handle state changes properly in automation scripts.
