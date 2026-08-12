/* eslint-disable no-undef */
/* global AudioWorkletProcessor, registerProcessor */

class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Buffer chunks of 4096 samples before sending to the main thread
    // This reduces the number of postMessage calls for better performance
    this.bufferSize = 4096;
    this.buffer = new Float32Array(this.bufferSize);
    this.bytesWritten = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    if (input && input.length > 0) {
      const channelData = input[0]; // Extract mono audio
      for (let i = 0; i < channelData.length; i++) {
        this.buffer[this.bytesWritten++] = channelData[i];
        
        // Once the buffer is full, send it to the React hook and reset
        if (this.bytesWritten >= this.bufferSize) {
          this.port.postMessage(this.buffer);
          this.buffer = new Float32Array(this.bufferSize);
          this.bytesWritten = 0;
        }
      }
    }
    // Keep the processor alive
    return true; 
  }
}

registerProcessor('audio-processor', AudioProcessor);