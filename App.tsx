import React, { useState, useEffect, createContext, useContext } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  Alert,
  Platform,
  BackHandler,
  ImageBackground,
  Modal,
  FlatList,
  ActivityIndicator,
} from 'react-native';
import {
  checkMultiple,
  requestMultiple,
  openSettings,
  PERMISSIONS,
  RESULTS,
} from 'react-native-permissions';
import BluetoothSerial from 'react-native-bluetooth-serial';

// ─────────────────────────────────────────────────────────────────────────────
// BACKGROUND IMAGE CONFIG
// To use a background image:
//   1. Place your image at:  assets/bg.png  (in your project root)
//   2. Change the line below to:  const BG_IMAGE = require('./assets/bg.png');
// Keep as null for plain black background:
const BG_IMAGE = require('./assets/bg.png');
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// SETUP STEPS:
//
// 1. Install:
//      yarn add react-native-permissions
//
// 2. android/app/src/main/AndroidManifest.xml — add inside <manifest>:
//
//   <uses-permission android:name="android.permission.BLUETOOTH"
//       android:maxSdkVersion="30" />
//   <uses-permission android:name="android.permission.BLUETOOTH_ADMIN"
//       android:maxSdkVersion="30" />
//   <uses-permission android:name="android.permission.BLUETOOTH_SCAN"
//       android:usesPermissionFlags="neverForLocation" />
//   <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
//   <uses-permission android:name="android.permission.BLUETOOTH_ADVERTISE" />
//   <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"
//       android:maxSdkVersion="30" />
//   <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION"
//       android:maxSdkVersion="28" />
// ─────────────────────────────────────────────────────────────────────────────

// ── Screen wrapper — uses ImageBackground only when BG_IMAGE is set ──────────
const ScreenWrapper = ({ children }) => {
  if (BG_IMAGE) {
    return (
      <ImageBackground source={BG_IMAGE} style={styles.container} resizeMode="cover">
        <View style={styles.bgOverlay}>{children}</View>
      </ImageBackground>
    );
  }
  return <View style={styles.container}>{children}</View>;
};

// ─── Bluetooth Context ────────────────────────────────────────────────────────
const BluetoothContext = createContext();

const BluetoothProvider = ({ children }) => {
  const [connected, setConnected]             = useState(false);
  const [deviceName, setDeviceName]           = useState('');
  const [pairedDevices, setPairedDevices]     = useState([]);
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [scanning, setScanning]               = useState(false);

  // ── Permissions via react-native-permissions ──────────────────────────────
  const requestPermissions = async () => {
    if (Platform.OS !== 'android') return true;

    const apiLevel = Platform.Version;

    // Choose permissions based on Android version
    const permissionsToRequest =
      apiLevel >= 31
        ? [
            PERMISSIONS.ANDROID.BLUETOOTH_SCAN,
            PERMISSIONS.ANDROID.BLUETOOTH_CONNECT,
            PERMISSIONS.ANDROID.BLUETOOTH_ADVERTISE,
          ]
        : [
            PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION,
          ];

    // 1. Check current status — skip dialog if already granted
    const statuses = await checkMultiple(permissionsToRequest);

    const alreadyGranted = Object.values(statuses).every(
      s => s === RESULTS.GRANTED
    );
    if (alreadyGranted) return true;

    // 2. If any permission is permanently blocked, send user to Settings
    const anyBlocked = Object.values(statuses).some(
      s => s === RESULTS.BLOCKED
    );
    if (anyBlocked) {
      Alert.alert(
        'Permissions Blocked',
        'Bluetooth permissions have been permanently denied.\n\nPlease enable them in Settings → Apps → Maicha Remote → Permissions.',
        [
          { text: 'Open Settings', onPress: () => openSettings() },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return false;
    }

    // 3. Request — system dialogs fire automatically one by one
    const results = await requestMultiple(permissionsToRequest);

    const allGranted = Object.values(results).every(
      s => s === RESULTS.GRANTED
    );

    if (!allGranted) {
      Alert.alert(
        'Permissions Needed',
        'Bluetooth permissions are required to connect to devices.',
        [
          { text: 'Try Again', onPress: () => requestPermissions() },
          { text: 'Open Settings', onPress: () => openSettings() },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return false;
    }

    return true;
  };

  // ── Fetch paired devices & open picker modal ──────────────────────────────
  const openDeviceList = async () => {
    try {
      setScanning(true);
      const devices = await BluetoothSerial.list();
      setScanning(false);

      if (devices.length === 0) {
        Alert.alert(
          'No Devices Found',
          'No paired Bluetooth devices found.\nPair your device in Android Bluetooth settings first.'
        );
        return;
      }

      setPairedDevices(devices);
      setShowDeviceModal(true);
    } catch (error) {
      setScanning(false);
      Alert.alert('Error', 'Could not fetch devices: ' + error.message);
    }
  };

  // ── Connect to any chosen device ──────────────────────────────────────────
  const connectToDevice = async (device) => {
    setShowDeviceModal(false);
    try {
      if (connected) {
        await BluetoothSerial.disconnect();
        setConnected(false);
      }
      await BluetoothSerial.connect(device.id);
      setConnected(true);
      setDeviceName(device.name || device.id);
    } catch (error) {
      setConnected(false);
      Alert.alert(
        'Connection Failed',
        'Could not connect to ' + (device.name || device.id) + '\n' + error.message
      );
    }
  };

  // ── Auto-connect on startup ───────────────────────────────────────────────
  const autoConnect = async () => {
    try {
      const devices = await BluetoothSerial.list();
      if (devices.length === 0) return;

      if (devices.length === 1) {
        await BluetoothSerial.connect(devices[0].id);
        setConnected(true);
        setDeviceName(devices[0].name || devices[0].id);
      } else {
        setPairedDevices(devices);
        setShowDeviceModal(true);
      }
    } catch (error) {
      console.error('Auto-connect error:', error);
    }
  };

  // ── Enable Bluetooth automatically, then auto-connect ────────────────────
  const checkBluetoothEnabled = async () => {
    try {
      const enabled = await BluetoothSerial.isEnabled();
      if (!enabled) {
        try {
          await BluetoothSerial.enable(); // Fires Android system BT enable dialog
          setTimeout(autoConnect, 1000);
        } catch (error) {
          Alert.alert(
            'Bluetooth Disabled',
            'Please enable Bluetooth to use Maicha Remote.',
            [{ text: 'OK' }]
          );
        }
      } else {
        autoConnect();
      }
    } catch (error) {
      console.error('Check Bluetooth error:', error);
    }
  };

  // ── Send command to connected device ─────────────────────────────────────
  const sendCommand = async (command) => {
    if (!connected) {
      Alert.alert('Not Connected', 'Please select a Bluetooth device first', [
        { text: 'Select Device', onPress: openDeviceList },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    try {
      await BluetoothSerial.write(command);
      console.log('Sent:', command);
    } catch (error) {
      console.error('Send error:', error);
      setConnected(false);
      Alert.alert(
        'Connection Lost',
        'The connection was dropped.',
        [
          { text: 'Reconnect', onPress: openDeviceList },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    }
  };

  // ── Disconnect ────────────────────────────────────────────────────────────
  const disconnect = async () => {
    try {
      await BluetoothSerial.disconnect();
      setConnected(false);
      setDeviceName('');
    } catch (error) {
      console.error('Disconnect error:', error);
    }
  };

  // ── Init: permissions → enable BT → auto-connect ─────────────────────────
  useEffect(() => {
    requestPermissions().then(granted => {
      if (granted) checkBluetoothEnabled();
    });
    return () => { disconnect(); };
  }, []);

  // ── Device picker modal ───────────────────────────────────────────────────
  const DeviceModal = () => (
    <Modal
      visible={showDeviceModal}
      transparent={true}
      animationType="slide"
      onRequestClose={() => setShowDeviceModal(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select Device</Text>
            <TouchableOpacity onPress={() => setShowDeviceModal(false)}>
              <Text style={styles.modalClose}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.modalSubtitle}>
            {pairedDevices.length} paired device{pairedDevices.length !== 1 ? 's' : ''} found
          </Text>

          <FlatList
            data={pairedDevices}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[
                  styles.deviceItem,
                  connected && deviceName === (item.name || item.id) && styles.deviceItemActive,
                ]}
                onPress={() => connectToDevice(item)}
              >
                <View style={styles.deviceIcon}>
                  <Text style={styles.deviceIconText}>⬡</Text>
                </View>
                <View style={styles.deviceInfo}>
                  <Text style={styles.deviceName}>{item.name || 'Unknown Device'}</Text>
                  <Text style={styles.deviceId}>{item.id}</Text>
                </View>
                {connected && deviceName === (item.name || item.id) && (
                  <Text style={styles.deviceConnected}>✓ Connected</Text>
                )}
              </TouchableOpacity>
            )}
            ItemSeparatorComponent={() => <View style={styles.deviceSeparator} />}
          />

          <TouchableOpacity
            style={styles.modalRefreshButton}
            onPress={() => {
              setShowDeviceModal(false);
              setTimeout(openDeviceList, 300);
            }}
          >
            <Text style={styles.modalRefreshText}>↻  Refresh List</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  return (
    <BluetoothContext.Provider
      value={{ connected, deviceName, sendCommand, openDeviceList, scanning, disconnect }}
    >
      <DeviceModal />
      {children}
    </BluetoothContext.Provider>
  );
};

const useBluetoothContext = () => useContext(BluetoothContext);

// ─── Connection Status Strip (shown under header on every screen) ─────────────
const StatusStrip = ({ showDisconnect = false }) => {
  const { connected, deviceName, openDeviceList, disconnect, scanning } = useBluetoothContext();

  return (
    <View style={styles.statusBar}>
      <View style={[styles.statusDot, { backgroundColor: connected ? '#4CAF50' : '#FF5252' }]} />
      <Text style={styles.statusBarText} numberOfLines={1}>
        {scanning ? 'Scanning...' : connected ? deviceName : 'Not Connected'}
      </Text>
      {scanning && <ActivityIndicator size="small" color="#FFFFFF" style={{ marginLeft: 6 }} />}
      {connected && showDisconnect && (
        <TouchableOpacity onPress={disconnect} style={styles.statusDisconnectBtn}>
          <Text style={styles.statusDisconnectText}>Disconnect</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity onPress={openDeviceList} style={styles.statusConnectBtn}>
        <Text style={styles.statusConnectText}>{connected ? '⇄ Switch' : '+ Connect'}</Text>
      </TouchableOpacity>
    </View>
  );
};

// ─── Front Page ───────────────────────────────────────────────────────────────
const FrontPage = ({ navigation }) => {
  const { sendCommand } = useBluetoothContext();

  return (
    <ScreenWrapper>
      <StatusBar hidden={true} />
      <View style={styles.header}>
        <Text style={styles.headerText}>Maicha Remote</Text>
      </View>
      <StatusStrip showDisconnect={true} />
      <View style={styles.content}>
        <TouchableOpacity
          style={[styles.menuButton, styles.buttonRed]}
          onPress={() => navigation.navigate('Table')}
        >
          <Text style={styles.menuButtonText}>TABLE</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.menuButton, styles.buttonRed]}
          onPress={() => navigation.navigate('Voice')}
        >
          <Text style={styles.menuButtonText}>VOICE</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.menuButton, styles.buttonRed]}
          onPress={() => { sendCommand('MAN\n'); navigation.navigate('Manual'); }}
        >
          <Text style={styles.menuButtonText}>MANUAL</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity style={styles.stopButton} onPress={() => sendCommand('S\n')}>
        <Text style={styles.stopButtonText}>STOP</Text>
      </TouchableOpacity>
    </ScreenWrapper>
  );
};

// ─── Table Page ───────────────────────────────────────────────────────────────
const TablePage = ({ navigation }) => {
  const { sendCommand } = useBluetoothContext();

  useEffect(() => {
    const h = BackHandler.addEventListener('hardwareBackPress', () => { navigation.goBack(); return true; });
    return () => h.remove();
  }, []);

  return (
    <ScreenWrapper>
      <StatusBar hidden={true} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backButton}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerText}>Table Control</Text>
      </View>
      <StatusStrip />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {[1, 2, 3, 4, 5, 6, 7].map((num) => (
          <TouchableOpacity
            key={num}
            style={[styles.largeButton, styles.buttonDark]}
            onPress={() => sendCommand(`T${num}\n`)}
          >
            <Text style={styles.largeButtonText}>TABLE {num}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <TouchableOpacity style={styles.stopButton} onPress={() => sendCommand('S\n')}>
        <Text style={styles.stopButtonText}>STOP</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.stopButton, { backgroundColor: '#FFFFFF' }]} onPress={() => sendCommand('R\n')}>
      <Text style={[styles.stopButtonText, { color: '#666666' }]}>RETURN</Text>
      </TouchableOpacity>
    </ScreenWrapper>
  );
};

// ─── Voice Page ───────────────────────────────────────────────────────────────
const VoicePage = ({ navigation }) => {
  const { sendCommand } = useBluetoothContext();

  useEffect(() => {
    const h = BackHandler.addEventListener('hardwareBackPress', () => { navigation.goBack(); return true; });
    return () => h.remove();
  }, []);

  return (
    <ScreenWrapper>
      <StatusBar hidden={true} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backButton}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerText}>Voice Control</Text>
      </View>
      <StatusStrip />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {Array.from({ length: 15 }, (_, i) => i + 1).map((num) => (
          <TouchableOpacity
            key={num}
            style={[styles.largeButton, styles.buttonDark]}
            onPress={() => sendCommand(`V${num}\n`)}
          >
            <Text style={styles.largeButtonText}>VOICE {num}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <TouchableOpacity style={styles.stopButton} onPress={() => sendCommand('S\n')}>
        <Text style={styles.stopButtonText}>STOP</Text>
      </TouchableOpacity>
    </ScreenWrapper>
  );
};

// ─── Manual Page ──────────────────────────────────────────────────────────────
const ManualPage = ({ navigation }) => {
  const { sendCommand } = useBluetoothContext();

  useEffect(() => {
    const h = BackHandler.addEventListener('hardwareBackPress', () => { navigation.goBack(); return true; });
    return () => h.remove();
  }, []);

  return (
    <ScreenWrapper>
      <StatusBar hidden={true} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backButton}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerText}>Manual Control</Text>
      </View>
      <StatusStrip />
      <View style={styles.manualContent}>
        <View style={styles.manualRow}>
          <TouchableOpacity
            style={[styles.arrowButton, styles.buttonDark]}
            onPressIn={() => sendCommand('MF\n')}
            onPressOut={() => sendCommand('MS\n')}
          >
            <Text style={styles.arrowText}>▲</Text>
            <Text style={styles.arrowLabel}>FORWARD</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.manualRow}>
          <TouchableOpacity
            style={[styles.arrowButton, styles.buttonDark]}
            onPressIn={() => sendCommand('ML\n')}
            onPressOut={() => sendCommand('MS\n')}
          >
            <Text style={styles.arrowText}>◄</Text>
            <Text style={styles.arrowLabel}>LEFT</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.centerStopButton}
            onPress={() => sendCommand('S\n')}
          >
            <Text style={styles.stopButtonText}>STOP</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.arrowButton, styles.buttonDark]}
            onPressIn={() => sendCommand('MR\n')}
            onPressOut={() => sendCommand('MS\n')}
          >
            <Text style={styles.arrowText}>►</Text>
            <Text style={styles.arrowLabel}>RIGHT</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.manualRow}>
          <TouchableOpacity
            style={[styles.arrowButton, styles.buttonDark]}
            onPressIn={() => sendCommand('MB\n')}
            onPressOut={() => sendCommand('MS\n')}
          >
            <Text style={styles.arrowText}>▼</Text>
            <Text style={styles.arrowLabel}>BACKWARD</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScreenWrapper>
  );
};

// ─── App Root ─────────────────────────────────────────────────────────────────
const App = () => {
  const [currentScreen, setCurrentScreen] = useState('Front');
  const navigation = {
    navigate: (screen) => setCurrentScreen(screen),
    goBack:   ()       => setCurrentScreen('Front'),
  };

  return (
    <BluetoothProvider>
      {currentScreen === 'Front'  && <FrontPage  navigation={navigation} />}
      {currentScreen === 'Table'  && <TablePage  navigation={navigation} />}
      {currentScreen === 'Voice'  && <VoicePage  navigation={navigation} />}
      {currentScreen === 'Manual' && <ManualPage navigation={navigation} />}
    </BluetoothProvider>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container:    { flex: 1, backgroundColor: '#000000' },
  bgOverlay:    { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },

  header: {
    backgroundColor: 'rgba(136,136,136,0.9)',
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerText: {
    color: '#FFFFFF', fontSize: 20, fontWeight: 'bold',
    flex: 1, textAlign: 'center',
  },
  backButton: {
    color: '#FFFFFF', fontSize: 16, fontWeight: 'bold', paddingRight: 10,
  },

  statusBar: {
    backgroundColor: 'rgba(30,30,30,0.95)',
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 7,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  statusDot: { width: 9, height: 9, borderRadius: 5, marginRight: 8 },
  statusBarText: { color: '#CCCCCC', fontSize: 13, flex: 1 },
  statusConnectBtn: {
    backgroundColor: 'rgba(181,63,63,0.85)',
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, marginLeft: 6,
  },
  statusConnectText: { color: '#FFFFFF', fontSize: 12, fontWeight: 'bold' },
  statusDisconnectBtn: {
    backgroundColor: 'rgba(80,80,80,0.9)',
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, marginLeft: 4,
  },
  statusDisconnectText: { color: '#FFAAAA', fontSize: 11 },

  content: { flex: 1, justifyContent: 'center', padding: 20 },
  menuButton: {
    height: 100, borderRadius: 15, justifyContent: 'center', alignItems: 'center',
    marginVertical: 15, elevation: 5,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3, shadowRadius: 5,
  },
  menuButtonText: {
    color: '#FFFFFF', fontSize: 32, fontWeight: 'bold', letterSpacing: 2,
  },
  buttonRed:  { backgroundColor: 'rgba(181,63,63,0.85)' },
  buttonDark: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  stopButton: {
    backgroundColor: '#FF0000', height: 80, justifyContent: 'center',
    alignItems: 'center', margin: 20, borderRadius: 15, elevation: 5,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 5,
  },
  stopButtonText: {
    color: '#FFFFFF', fontSize: 28, fontWeight: 'bold', letterSpacing: 3,
  },

  scrollContent: { padding: 20, paddingBottom: 120 },
  largeButton: {
    height: 80, borderRadius: 12, justifyContent: 'center', alignItems: 'center',
    marginVertical: 10, elevation: 4,
    shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3, shadowRadius: 4,
  },
  largeButtonText: {
    color: '#FFFFFF', fontSize: 24, fontWeight: 'bold', letterSpacing: 1,
  },

  manualContent: {
    flex: 1, justifyContent: 'center', alignItems: 'center', padding: 15,
  },
  manualRow: {
    flexDirection: 'row', justifyContent: 'center',
    alignItems: 'center', marginVertical: 0, marginHorizontal:10,
    width: '80%',
  },
  arrowButton: {
    width: 120, height: 120, borderRadius: 60,
    justifyContent: 'center', alignItems: 'center', margin: 10, elevation: 5,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3, shadowRadius: 5,
  },
  arrowText:  { color: '#FFFFFF', fontSize: 40, fontWeight: 'bold' },
  arrowLabel: { color: '#FFFFFF', fontSize: 12, fontWeight: 'bold', marginTop: 5 },
  centerStopButton: {
    width: 130, height: 130, borderRadius: 65, backgroundColor: '#FF0000',
    justifyContent: 'center', alignItems: 'center', margin: 10, elevation: 6,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 5,
  },

  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#1A1A1A', borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingBottom: 30, maxHeight: '70%',
    borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: 20, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  modalTitle: {
    color: '#FFFFFF', fontSize: 18, fontWeight: 'bold', letterSpacing: 1,
  },
  modalClose:    { color: '#999999', fontSize: 18, padding: 4 },
  modalSubtitle: {
    color: '#888888', fontSize: 12, paddingHorizontal: 20,
    paddingTop: 10, paddingBottom: 6, textTransform: 'uppercase', letterSpacing: 1,
  },
  deviceItem: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 14,
  },
  deviceItemActive: { backgroundColor: 'rgba(181,63,63,0.15)' },
  deviceIcon: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(181,63,63,0.3)',
    justifyContent: 'center', alignItems: 'center', marginRight: 14,
  },
  deviceIconText: { color: '#FF6B6B', fontSize: 18 },
  deviceInfo:     { flex: 1 },
  deviceName:     { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  deviceId: {
    color: '#666666', fontSize: 11, marginTop: 2,
    fontFamily: Platform.OS === 'android' ? 'monospace' : 'Courier New',
  },
  deviceConnected: { color: '#4CAF50', fontSize: 12, fontWeight: 'bold' },
  deviceSeparator: {
    height: 1, backgroundColor: 'rgba(255,255,255,0.05)', marginLeft: 74,
  },
  modalRefreshButton: {
    marginHorizontal: 20, marginTop: 16, paddingVertical: 12, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.07)', alignItems: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  modalRefreshText: {
    color: '#AAAAAA', fontSize: 14, fontWeight: '600', letterSpacing: 0.5,
  },
});

export default App;