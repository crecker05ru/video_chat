<template>
  <div class="container">
    <!-- Форма входа -->
    <div v-if="!joined" class="join-form">
      <h1>Video Chat</h1>
      <div class="form-group">
        <input 
          v-model="userName" 
          type="text" 
          placeholder="Ваше имя"
          @keyup.enter="joinRoom"
        >
      </div>
      <div class="form-group">
        <input 
          v-model="roomId" 
          type="text" 
          placeholder="ID комнаты"
          @keyup.enter="joinRoom"
        >
      </div>
      <button class="btn btn-primary" @click="joinRoom">
        Присоединиться
      </button>
    </div>

    <!-- Видеочат -->
    <div v-else class="video-chat">
      <div class="status">
        Комната: {{ roomId }} | Пользователей: {{ users.length + 1 }}
      </div>
      
      <div class="video-grid">
        <!-- Локальное видео -->
        <div class="video-container">
          <video ref="localVideo" autoplay muted playsinline></video>
          <div class="video-label">{{ userName }} (Вы)</div>
        </div>
        
        <!-- Удаленные видео -->
        <div 
          v-for="user in users" 
          :key="user.socketId" 
          class="video-container"
        >
          <video 
            :ref="el => setRemoteVideoRef(el, user.socketId)" 
            autoplay 
            playsinline
          ></video>
          <div class="video-label">{{ user.userName }}</div>
        </div>
      </div>

      <div class="controls">
        <button 
          class="btn" 
          :class="isVideoEnabled ? 'btn-secondary' : 'btn-danger'"
          @click="toggleVideo"
        >
          {{ isVideoEnabled ? 'Выключить видео' : 'Включить видео' }}
        </button>
        
        <button 
          class="btn" 
          :class="isAudioEnabled ? 'btn-secondary' : 'btn-danger'"
          @click="toggleAudio"
        >
          {{ isAudioEnabled ? 'Выключить звук' : 'Включить звук' }}
        </button>
        
        <button 
          class="btn" 
          :class="isScreenSharing ? 'btn-danger' : 'btn-secondary'"
          @click="toggleScreenShare"
        >
          {{ isScreenSharing ? 'Остановить демонстрацию' : 'Демонстрация экрана' }}
        </button>
        
        <button 
          class="btn" 
          :class="isRecording ? 'btn-danger' : 'btn-secondary'"
          @click="toggleRecording"
        >
          {{ isRecording ? 'Остановить запись' : 'Начать запись' }}
        </button>
        
        <button class="btn btn-danger" @click="leaveRoom">
          Покинуть комнату
        </button>
      </div>
    </div>

    <!-- Индикатор записи -->
    <div v-if="isRecording" class="recording-indicator">
      🔴 Запись...
    </div>
  </div>
</template>

<script>
import { ref, onUnmounted } from 'vue'

export default {
  name: 'App',
  setup() {
    // Состояние приложения
    const joined = ref(false)
    const userName = ref('')
    const roomId = ref('')
    const users = ref([])
    
    // Медиа состояние
    const isVideoEnabled = ref(true)
    const isAudioEnabled = ref(true)
    const isScreenSharing = ref(false)
    const isRecording = ref(false)
    
    // Refs
    const localVideo = ref(null)
    const remoteVideos = ref(new Map())
    
    // WebRTC
    const peerConnections = ref(new Map())
    const localStream = ref(null)
    const screenStream = ref(null)
    const mediaRecorder = ref(null)
    const recordedChunks = ref([])
    
    // WebSocket
    const ws = ref(null)
    const socketId = ref(null)
    
    // Установка ref для удаленного видео
    const setRemoteVideoRef = (el, socketId) => {
      if (el) {
        remoteVideos.value.set(socketId, el)
      }
    }
    
    // Создание WebSocket соединения
    const createWebSocket = () => {
      return new Promise((resolve, reject) => {
        const websocket = new WebSocket('ws://localhost:3001')
        
        websocket.onopen = () => {
          console.log('WebSocket connected')
          resolve(websocket)
        }
        
        websocket.onerror = (error) => {
          console.error('WebSocket error:', error)
          reject(error)
        }
        
        websocket.onclose = () => {
          console.log('WebSocket disconnected')
        }
      })
    }
    
    // Отправка сообщения через WebSocket
    const sendMessage = (type, payload) => {
      if (ws.value && ws.value.readyState === WebSocket.OPEN) {
        ws.value.send(JSON.stringify({ type, ...payload }))
      }
    }
    
    // Присоединение к комнате
    const joinRoom = async () => {
      if (!userName.value || !roomId.value) return
      
      try {
        // Получение локального потока
        localStream.value = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true
        })
        
        if (localVideo.value) {
          localVideo.value.srcObject = localStream.value
        }
        
        // Подключение к WebSocket
        ws.value = await createWebSocket()
        
        ws.value.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data)
            handleWebSocketMessage(data)
          } catch (error) {
            console.error('Error parsing message:', error)
          }
        }
        
        // Отправка сообщения о присоединении
        sendMessage('join-room', {
          roomId: roomId.value,
          userId: 'temp-user-id',
          userName: userName.value
        })
        
        joined.value = true
        
      } catch (error) {
        console.error('Ошибка при присоединении:', error)
        alert('Ошибка доступа к камере/микрофону')
      }
    }
    
    // Обработка сообщений от WebSocket
    const handleWebSocketMessage = (data) => {
      const { type, ...payload } = data
      
      switch (type) {
        case 'connected':
          console.log('Connected to server')
          break
        case 'existing-users':
          payload.users.forEach(user => {
            createPeerConnection(user.socketId)
          })
          break
        case 'user-joined':
          users.value.push({
            socketId: payload.socketId,
            userName: payload.userName
          })
          createPeerConnection(payload.socketId)
          break
        case 'user-left':
          peerConnections.value.delete(payload.socketId)
          remoteVideos.value.delete(payload.socketId)
          users.value = users.value.filter(u => u.socketId !== payload.socketId)
          break
        case 'offer':
          handleOffer(payload)
          break
        case 'answer':
          handleAnswer(payload)
          break
        case 'ice-candidate':
          handleIceCandidate(payload)
          break
        case 'room-full':
          alert('Комната переполнена!')
          break
      }
    }
    
    // Создание peer connection
    const createPeerConnection = async (targetSocketId) => {
      const peerConnection = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' }
        ]
      })
      
      peerConnections.value.set(targetSocketId, peerConnection)
      
      // Добавление локального потока
      if (localStream.value) {
        localStream.value.getTracks().forEach(track => {
          peerConnection.addTrack(track, localStream.value)
        })
      }
      
      // Обработка удаленного потока
      peerConnection.ontrack = (event) => {
        const remoteVideo = remoteVideos.value.get(targetSocketId)
        if (remoteVideo) {
          remoteVideo.srcObject = event.streams[0]
        }
      }
      
      // ICE кандидаты
      peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
          sendMessage('ice-candidate', {
            target: targetSocketId,
            candidate: event.candidate
          })
        }
      }
      
      // Создание offer
      const offer = await peerConnection.createOffer()
      await peerConnection.setLocalDescription(offer)
      
      sendMessage('offer', {
        target: targetSocketId,
        offer: offer
      })
    }
    
    // Обработка offer
    const handleOffer = async (data) => {
      const { offer, sender } = data
      let peerConnection = peerConnections.value.get(sender)
      
      if (!peerConnection) {
        peerConnection = new RTCPeerConnection({
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' }
          ]
        })
        
        peerConnections.value.set(sender, peerConnection)
        
        // Добавление локального потока
        if (localStream.value) {
          localStream.value.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream.value)
          })
        }
        
        // Обработка удаленного потока
        peerConnection.ontrack = (event) => {
          const remoteVideo = remoteVideos.value.get(sender)
          if (remoteVideo) {
            remoteVideo.srcObject = event.streams[0]
          }
        }
        
        // ICE кандидаты
        peerConnection.onicecandidate = (event) => {
          if (event.candidate) {
            sendMessage('ice-candidate', {
              target: sender,
              candidate: event.candidate
            })
          }
        }
      }
      
      await peerConnection.setRemoteDescription(offer)
      
      const answer = await peerConnection.createAnswer()
      await peerConnection.setLocalDescription(answer)
      
      sendMessage('answer', {
        target: sender,
        answer: answer
      })
    }
    
    // Обработка answer
    const handleAnswer = async (data) => {
      const { answer, sender } = data
      const peerConnection = peerConnections.value.get(sender)
      if (!peerConnection) return
      
      await peerConnection.setRemoteDescription(answer)
    }
    
    // Обработка ICE кандидата
    const handleIceCandidate = async (data) => {
      const { candidate, sender } = data
      const peerConnection = peerConnections.value.get(sender)
      if (!peerConnection) return
      
      await peerConnection.addIceCandidate(candidate)
    }
    
    // Переключение видео
    const toggleVideo = () => {
      if (localStream.value) {
        const videoTrack = localStream.value.getVideoTracks()[0]
        if (videoTrack) {
          videoTrack.enabled = !videoTrack.enabled
          isVideoEnabled.value = videoTrack.enabled
        }
      }
    }
    
    // Переключение аудио
    const toggleAudio = () => {
      if (localStream.value) {
        const audioTrack = localStream.value.getAudioTracks()[0]
        if (audioTrack) {
          audioTrack.enabled = !audioTrack.enabled
          isAudioEnabled.value = audioTrack.enabled
        }
      }
    }
    
    // Демонстрация экрана
    const toggleScreenShare = async () => {
      try {
        if (!isScreenSharing.value) {
          screenStream.value = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true
          })
          
          // Замена видео трека
          const videoTrack = screenStream.value.getVideoTracks()[0]
          peerConnections.value.forEach(pc => {
            const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video')
            if (sender) {
              sender.replaceTrack(videoTrack)
            }
          })
          
          isScreenSharing.value = true
          
          // Обработка завершения демонстрации
          screenStream.value.getVideoTracks()[0].onended = () => {
            toggleScreenShare()
          }
        } else {
          // Возврат к камере
          if (localStream.value) {
            const videoTrack = localStream.value.getVideoTracks()[0]
            peerConnections.value.forEach(pc => {
              const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video')
              if (sender) {
                sender.replaceTrack(videoTrack)
              }
            })
          }
          
          screenStream.value.getTracks().forEach(track => track.stop())
          screenStream.value = null
          isScreenSharing.value = false
        }
      } catch (error) {
        console.error('Ошибка демонстрации экрана:', error)
      }
    }
    
    // Запись
    const toggleRecording = async () => {
      try {
        if (!isRecording.value) {
          // Создание медиа потока для записи
          const streams = [localStream.value]
          if (screenStream.value) {
            streams.push(screenStream.value)
          }
          
          // Объединение потоков
          const combinedStream = new MediaStream()
          streams.forEach(stream => {
            stream.getTracks().forEach(track => {
              combinedStream.addTrack(track)
            })
          })
          
          mediaRecorder.value = new MediaRecorder(combinedStream)
          recordedChunks.value = []
          
          mediaRecorder.value.ondataavailable = (event) => {
            if (event.data.size > 0) {
              recordedChunks.value.push(event.data)
            }
          }
          
          mediaRecorder.value.onstop = () => {
            const blob = new Blob(recordedChunks.value, { type: 'video/webm' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `video-chat-${Date.now()}.webm`
            a.click()
            URL.revokeObjectURL(url)
          }
          
          mediaRecorder.value.start()
          isRecording.value = true
        } else {
          if (mediaRecorder.value) {
            mediaRecorder.value.stop()
            isRecording.value = false
          }
        }
      } catch (error) {
        console.error('Ошибка записи:', error)
      }
    }
    
    // Покидание комнаты
    const leaveRoom = () => {
      // Остановка всех потоков
      if (localStream.value) {
        localStream.value.getTracks().forEach(track => track.stop())
      }
      if (screenStream.value) {
        screenStream.value.getTracks().forEach(track => track.stop())
      }
      if (mediaRecorder.value && isRecording.value) {
        mediaRecorder.value.stop()
      }
      
      // Закрытие peer connections
      peerConnections.value.forEach(pc => pc.close())
      
      // Отключение от WebSocket
      if (ws.value) {
        ws.value.close()
      }
      
      // Сброс состояния
      joined.value = false
      users.value = []
      peerConnections.value.clear()
      remoteVideos.value.clear()
      isScreenSharing.value = false
      isRecording.value = false
    }
    
    // Очистка при размонтировании
    onUnmounted(() => {
      leaveRoom()
    })
    
    return {
      joined,
      userName,
      roomId,
      users,
      isVideoEnabled,
      isAudioEnabled,
      isScreenSharing,
      isRecording,
      localVideo,
      joinRoom,
      toggleVideo,
      toggleAudio,
      toggleScreenShare,
      toggleRecording,
      leaveRoom,
      setRemoteVideoRef
    }
  }
}
</script>